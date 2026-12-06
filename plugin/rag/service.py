"""Private loopback HTTP service. No browser-visible credential or public bind."""

import asyncio
import hmac
import json
import logging
import os
import socket
from contextlib import asynccontextmanager
from pathlib import Path

os.environ.setdefault("PYTHON_DOTENV_DISABLED", "1")
os.environ.setdefault("TIKTOKEN_CACHE_DIR", str(Path(os.environ["SCHOLAR_RAG_MODEL_CACHE"]).parent / "tokenizers"))
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["HF_HUB_OFFLINE"] = "1"
logging.disable(logging.CRITICAL)

import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field, model_validator

from demo import DemoLibrary, merge_context
from documents import DocumentError
from embeddings import load_model
from engine import EMPTY, Library
from graph import focus_scope


class DocumentRequest(BaseModel):
    id: str = Field(pattern=r"^doc-[a-f0-9]{64}$")


class RemoveRequest(DocumentRequest):
    trash: bool = False


class FocusNode(BaseModel):
    id: str | None = Field(default=None, pattern=r"^(?:doc-|(?:demo-)?ent-)[a-f0-9]{64}$")
    cluster: str | None = Field(default=None, min_length=1, max_length=160)

    @model_validator(mode="after")
    def one_selector(self):
        if (self.id is None) == (self.cluster is None):
            raise ValueError("Select one focus")
        return self


class ContextRequest(BaseModel):
    query: str = Field(min_length=1, max_length=8000)
    documentId: str | None = Field(default=None, pattern=r"^doc-[a-f0-9]{64}$")
    focusNode: FocusNode | None = None
    timeline: bool = False


def require_token(authorization: str | None = Header(default=None)) -> None:
    expected = "Bearer " + os.environ["SCHOLAR_RAG_TOKEN"]
    if not authorization or not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(401, "Unauthorized")


async def serve():
    root = Path(os.environ["SCHOLAR_RAG_LIBRARY"]).resolve(strict=True)
    if not os.environ["SCHOLAR_RAG_TOKEN"]:
        raise RuntimeError("Missing private authentication token")
    library = Library(root)
    demo_path = os.environ.get("SCHOLAR_RAG_DEMO")
    demo_root = Path(demo_path) if demo_path else None
    demo = DemoLibrary(demo_root if demo_root and demo_root.is_absolute() and demo_root != root else None)

    @asynccontextmanager
    async def lifecycle(_app):
        model = asyncio.create_task(asyncio.to_thread(load_model))
        setup = asyncio.gather(library.start(model), demo.start(model))
        try:
            yield
        finally:
            setup.cancel()
            model.cancel()
            await asyncio.gather(setup, model, return_exceptions=True)
            await demo.stop()
            await library.stop()

    app = FastAPI(
        lifespan=lifecycle, docs_url=None, redoc_url=None, openapi_url=None,
        dependencies=[Depends(require_token)],
    )

    @app.get("/health")
    @app.get("/documents")
    async def documents():
        return demo.snapshot(library.snapshot())

    @app.get("/graph")
    async def graph():
        try:
            async with asyncio.timeout(4):
                return await demo.graph(await library.graph())
        except Exception:
            raise HTTPException(503, "暂时无法读取知识星图，请稍后重试。") from None

    @app.post("/scan")
    async def scan():
        return demo.snapshot(library.rescan())

    @app.post("/retry")
    async def retry(request: DocumentRequest):
        try:
            return demo.snapshot(library.retry(request.id))
        except DocumentError as error:
            raise HTTPException(409, str(error)) from None

    @app.post("/remove")
    async def remove(request: RemoveRequest):
        try:
            return demo.snapshot(await library.remove(request.id, request.trash))
        except (DocumentError, OSError) as error:
            message = str(error) if isinstance(error, DocumentError) else "暂时无法更新检索索引，原件保留。"
            raise HTTPException(409, message) from None

    @app.post("/context")
    async def context(request: ContextRequest):
        query = request.query.strip()
        if not query:
            return EMPTY
        focus, ids = None, None
        try:
            async with asyncio.timeout(7 if request.focusNode or request.timeline else 2):
                if request.focusNode:
                    current = await demo.graph(await library.graph())
                    scope = focus_scope(current, request.focusNode.model_dump(exclude_none=True), request.timeline)
                    if scope is None:
                        if current["state"] == "starting":
                            raise HTTPException(503, "星图资料仍在准备，请稍后重试。")
                        raise HTTPException(409, "当前星点已不在星图中，请重新选择。")
                    focus, ids = scope
                primary, seeded = await asyncio.gather(
                    library.context(query, request.documentId, ids, request.timeline),
                    demo.context(query, request.documentId, ids, request.timeline),
                    return_exceptions=True,
                )
                evidence = merge_context(primary if isinstance(primary, dict) else EMPTY,
                                         seeded if isinstance(seeded, dict) else EMPTY)
                return {**evidence, "focus": focus} if focus else evidence
        except HTTPException:
            raise
        except Exception:
            if request.focusNode:
                raise HTTPException(503, "暂时无法读取当前星系资料，请稍后重试。") from None
            return EMPTY

    @app.post("/demo/clear")
    async def clear_demo():
        try:
            return {"ok": True, "removed": await demo.clear()}
        except (DocumentError, OSError, ValueError) as error:
            detail = str(error) if isinstance(error, DocumentError) else "演示资料校验失败，已保留文件。"
            raise HTTPException(409, detail) from None

    @app.post("/shutdown")
    async def shutdown():
        asyncio.get_running_loop().call_later(0.1, setattr, server, "should_exit", True)
        return {"ok": True}

    server = uvicorn.Server(uvicorn.Config(
        app, host="127.0.0.1", port=0, access_log=False, log_level="critical",
        lifespan="on", timeout_graceful_shutdown=3,
    ))
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        running = asyncio.create_task(server.serve(sockets=[listener]))
        while not server.started and not running.done():
            await asyncio.sleep(0.01)
        if server.started:
            print(json.dumps({"type": "scholar-rag-ready", "port": port}), flush=True)
        await running


if __name__ == "__main__":
    asyncio.run(serve())
