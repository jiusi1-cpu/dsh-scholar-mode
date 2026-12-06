"""Page-local PDF extraction and offline Chinese OCR."""

import io
from functools import lru_cache
from importlib.util import find_spec
from pathlib import Path

IMAGE_TYPES = {".png", ".jpg", ".jpeg"}
DPI = 200
MAX_SCAN_PAGES = 200
MAX_PIXELS = 32_000_000


class RecognitionError(Exception):
    """A short explanation shown in the shelf."""


def model_paths() -> dict[str, str]:
    model_dir = Path(find_spec("rapidocr").origin).parent / "models"
    paths = {
        "Det.model_path": model_dir / "ch_PP-OCRv4_det_infer.onnx",
        "Cls.model_path": model_dir / "ch_ppocr_mobile_v2.0_cls_infer.onnx",
        "Rec.model_path": model_dir / "ch_PP-OCRv4_rec_infer.onnx",
    }
    if not all(path.is_file() for path in paths.values()):
        raise RecognitionError("本地中文 OCR 模型缺失，请修复插件运行环境。")
    return {setting: str(path) for setting, path in paths.items()}


@lru_cache(maxsize=1)
def pdf_recognizer():
    from rapidocr_pdf import RapidOCRPDF

    return RapidOCRPDF(dpi=DPI, ocr_params={
        **model_paths(),
        "Global.with_onnx": True,
        "EngineConfig.onnxruntime.use_cuda": False,
        "EngineConfig.onnxruntime.use_dml": False,
        "EngineConfig.onnxruntime.intra_op_num_threads": 2,
        "EngineConfig.onnxruntime.inter_op_num_threads": 1,
    })


def read_pdf(payload: bytes, recognize):
    import pymupdf

    try:
        with pymupdf.open(stream=payload, filetype="pdf") as document:
            if document.needs_pass:
                raise RecognitionError("PDF 有密码保护，请解锁副本后导入。")
            texts = {}
            scans = []
            pixels_per_point = (DPI / 72) ** 2
            for index, page in enumerate(document):
                text = page.get_text("text", sort=True).strip()
                if text:
                    texts[index] = text
                elif page.get_image_info() or page.get_drawings():
                    if page.rect.width * page.rect.height * pixels_per_point > MAX_PIXELS:
                        raise RecognitionError("PDF 含超大扫描页，请缩小页面后重新导入。")
                    scans.append(index)
                    if len(scans) > MAX_SCAN_PAGES:
                        raise RecognitionError("扫描页超过 200 页，请拆分 PDF 后导入。")
        if scans:
            recognize()
            for index, text, _confidence in pdf_recognizer()(payload, force_ocr=True, page_num_list=scans):
                if text.strip():
                    texts[index] = text
        for index in sorted(texts):
            yield f"[第 {index + 1} 页]\n{texts[index]}"
    except (pymupdf.FileDataError, pymupdf.EmptyFileError) as error:
        raise RecognitionError("无法读取 PDF，请检查文件是否完整。") from error


def read_image(payload: bytes, recognize):
    import numpy as np
    from PIL import Image, ImageOps, UnidentifiedImageError

    recognize()
    try:
        with Image.open(io.BytesIO(payload), formats=("PNG", "JPEG")) as original:
            if original.width * original.height > MAX_PIXELS:
                raise RecognitionError("图片超过 3200 万像素，请缩小后重新导入。")
            image = np.asarray(ImageOps.exif_transpose(original).convert("RGB"))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise RecognitionError("无法读取图片，请检查 PNG 或 JPEG 文件是否完整。") from error
    prediction = pdf_recognizer().ocr_engine(image)
    if prediction.txts:
        yield "\n".join(prediction.txts)


if __name__ == "__main__":
    import onnxruntime
    import pymupdf
    from rapidocr_pdf import RapidOCRPDF

    assert "CPUExecutionProvider" in onnxruntime.get_available_providers()
    model_paths()
