"""Offline Chinese embeddings shared between provisioning and the worker."""

import os
import sys

from fastembed import TextEmbedding
from tiktoken import get_encoding

MODEL = "BAAI/bge-small-zh-v1.5"
DIMENSION = 512


def load_model(local_only: bool = True) -> TextEmbedding:
    return TextEmbedding(
        model_name=MODEL,
        cache_dir=os.environ["SCHOLAR_RAG_MODEL_CACHE"],
        local_files_only=local_only,
        providers=["CPUExecutionProvider"],
        threads=min(4, os.cpu_count() or 1),
    )


if __name__ == "__main__":
    # Warm both native runtime components before writing the readiness marker.
    model = load_model(local_only="--local-only" in sys.argv[1:])
    vectors = list(model.embed(["中文资料库向量检查"]))
    if len(vectors) != 1 or vectors[0].shape != (DIMENSION,):
        raise RuntimeError("The configured local model returned an unexpected embedding shape.")
    get_encoding("o200k_base").encode("知识图谱")
