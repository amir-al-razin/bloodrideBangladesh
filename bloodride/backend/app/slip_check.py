"""OCR for the doctor's slip. Owner: see docs/packages.json

Python only reads the text. The decision (auto_verified or needs_review) is made in the
database by auto_check_slip(), so the rule lives in one place.
If Tesseract is not installed, the text is empty and every slip goes to admin review.
"""
import io
import logging
import shutil

from PIL import Image, ImageOps

MAX_IMAGE_PIXELS = 25_000_000
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

from .config import TESSERACT_CMD

log = logging.getLogger("bloodride.ocr")

try:
    import pytesseract
except ImportError:          # the package is in requirements.txt; this only guards odd setups
    pytesseract = None

_CANDIDATES = [TESSERACT_CMD, shutil.which("tesseract") or "",
               r"C:\Program Files\Tesseract-OCR\tesseract.exe"]


def _find_tesseract() -> str:
    for path in _CANDIDATES:
        if path and shutil.which(path):
            return path
    return ""


TESSERACT = _find_tesseract() if pytesseract else ""
if TESSERACT:
    pytesseract.pytesseract.tesseract_cmd = TESSERACT
else:
    log.warning("Tesseract not found: the slip reader is off, staff check every slip by eye")


def ocr_available() -> bool:
    return bool(TESSERACT)


def validate_image_dimensions(data: bytes) -> tuple[bool, str | None]:
    """Read only the image header and reject decompression bombs (> 25M pixels) before decoding."""
    try:
        with Image.open(io.BytesIO(data)) as img:
            w, h = img.size
            if w <= 0 or h <= 0 or w * h > MAX_IMAGE_PIXELS:
                return False, "Image dimensions exceed 25 megapixels"
            return True, None
    except Image.DecompressionBombError:
        return False, "Image dimensions exceed 25 megapixels"
    except Exception:
        return False, "The uploaded file is not a valid image"


def compute_dhash(path: str) -> str | None:
    """Compute a 64-bit perceptual difference hash (16 hex chars) for near-duplicate detection.
    Works without Tesseract (Pillow only)."""
    try:
        img = ImageOps.exif_transpose(Image.open(path)).convert("L").resize((9, 8), Image.Resampling.LANCZOS)
        pixels = list(img.getdata())
        bits = 0
        for row in range(8):
            offset = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if pixels[offset + col] > pixels[offset + col + 1] else 0)
        return f"{bits:016x}"
    except Exception as exc:
        log.warning("dHash failed for %s: %s", path, exc)
        return None


def read_slip(path: str) -> str:
    """Return the slip's text, or '' when OCR is unavailable or fails.
    Tries eng+ben first so Bengali slips are read; falls back to eng if ben traineddata is absent."""
    if not TESSERACT:
        return ""
    try:
        img = Image.open(path)
        img = ImageOps.exif_transpose(img).convert("L")      # phone photos: fix rotation, greyscale
        if img.width < 1400:                                  # small photos read better enlarged
            scale = 1400 / img.width
            img = img.resize((1400, int(img.height * scale)))
        try:
            return pytesseract.image_to_string(img, lang="eng+ben")
        except Exception:                                     # ben traineddata may not be installed
            return pytesseract.image_to_string(img, lang="eng")
    except Exception as exc:                                  # a bad image must not block the request
        log.warning("OCR failed for %s: %s", path, exc)
        return ""
