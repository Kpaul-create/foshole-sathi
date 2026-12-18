"""On-device-server MobileNet image sorting; never diagnose crop disease."""
from __future__ import annotations

from io import BytesIO
from pathlib import Path
import threading

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

from .accounts import Problem, require

ROOT = Path(__file__).resolve().parents[2]
MAX_PHOTO_BYTES = 32_000_000
MODEL = ROOT / ".models" / "mobilenet-v3-small.onnx"
LABELS = ROOT / ".models" / "imagenet-classes.txt"
LOCK = threading.Lock()
_session = None
_classes = None
register_heif_opener()
_PLANT_HINTS = {
    "acorn", "artichoke", "banana", "bell pepper", "broccoli", "cabbage",
    "cauliflower", "corn", "cucumber", "fig", "flower", "jackfruit", "leaf",
    "lemon", "maize", "mushroom", "orange", "pineapple", "plant", "potato",
    "squash", "strawberry", "tomato", "zucchini",
}


def _model():
    global _session, _classes
    with LOCK:
        if _session is None:
            if not MODEL.is_file() or not LABELS.is_file():
                raise RuntimeError("Run `npm run models` to install the local photo classifier.")
            import onnxruntime
            labels = LABELS.read_text(encoding="utf-8").splitlines()
            if len(labels) != 1000:
                raise RuntimeError("The local photo classifier label file is invalid.")
            _session = onnxruntime.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
            _classes = labels
        return _session, _classes


def _category(label):
    words = set(label.casefold().replace("-", " ").split())
    return "plant" if any(hint in label.casefold() or hint in words for hint in _PLANT_HINTS) else "other"


def classify_image(image):
    session, labels = _model()
    image = ImageOps.fit(image.convert("RGB"), (224, 224), method=Image.Resampling.BILINEAR)
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    pixels = ((pixels - mean) / std).transpose(2, 0, 1)[None, ...]
    with LOCK:
        output = session.run(None, {session.get_inputs()[0].name: pixels})[0][0]
    output = output.astype(np.float64)
    output -= output.max()
    probabilities = np.exp(output)
    probabilities /= probabilities.sum()
    index = int(np.argmax(probabilities))
    label = labels[index]
    return {
        "category": _category(label),
        "label": label,
        "confidence": round(float(probabilities[index]), 4),
    }


def prepare_photo(data):
    require(isinstance(data, bytes) and 1024 <= len(data) <= MAX_PHOTO_BYTES, "photo_size", 413)
    try:
        with Image.open(BytesIO(data)) as original:
            require(original.format in {"JPEG", "PNG", "WEBP", "AVIF", "HEIF"}, "photo_type", 415)
            require(original.width >= 160 and original.height >= 160
                    and original.width * original.height <= 32_000_000, "photo_size", 413)
            image = ImageOps.exif_transpose(original).convert("RGB")
            image.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise Problem("photo_invalid", 422) from exc

    guess = classify_image(image)
    output = BytesIO()
    image.save(output, format="JPEG", quality=82, optimize=True)
    return output.getvalue(), guess
