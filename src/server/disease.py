"""Local, CPU-only crop leaf disease screening.

The model is a pinned int8 MobileNetV2 fine-tuned on PlantVillage. It returns a
label and a confidence from a FIXED class list. It is a screening aid only: it
never prescribes a chemical or claims a confirmed diagnosis.
"""
from __future__ import annotations

from io import BytesIO
import json
import re
import threading

import numpy as np
from PIL import Image, ImageOps

from .vision import ROOT

MODEL = ROOT / ".models" / "plant-disease-int8.onnx"
CONFIG = ROOT / ".models" / "plant-disease-config.json"
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)

_LOCK = threading.Lock()
_SESSION = None
_LABELS: list[str] = []

# Keys are the exact model labels. Values are safe, non-prescriptive next steps.
# A model label is reported verbatim; advice never adds a dose, a product or a cure.
_GUIDANCE = {
    "unmatched": {
        "en": "This scan could not verify your crop. Show the leaf to a local extension worker before acting on any result.",
        "bn": "ছবি থেকে আপনার ফসলটি নিশ্চিত করা যায়নি। কোনো সিদ্ধান্তের আগে স্থানীয় কৃষি সহায়ককে পাতাটি দেখান।",
    },
    "healthy": {
        "en": "No obvious leaf spotting in this photo. Keep observing new leaves and compare with the next scan.",
        "bn": "এই ছবিতে পাতায় স্পষ্ট দাগ দেখা যাচ্ছে না। নতুন পাতা দেখতে থাকুন এবং পরের ছবির সঙ্গে মিলিয়ে দেখুন।",
    },
    "diseased": {
        "en": "This photo may show a leaf problem. Show the same leaf to a local agricultural extension worker before taking any action.",
        "bn": "এই ছবিতে পাতার সমস্যা দেখা যেতে পারে। কোনো পদক্ষেপের আগে একই পাতা স্থানীয় কৃষি সহায়ককে দেখান।",
    },
}

# Crop names used by the app (farmer's own words are preserved separately).
_CROP_KEYS = {
    "tomato": "tomato", "টমেটো": "tomato", "potato": "potato", "আলু": "potato",
    "corn": "maize", "maize": "maize", "ভুট্টা": "maize", "macai": "maize",
    "apple": "apple", "grape": "grape", "pepper": "pepper", "chili": "pepper",
    "strawberry": "strawberry", "blueberry": "blueberry", "cherry": "cherry",
    "peach": "peach", "orange": "citrus", "citrus": "citrus", "soy": "soybean", "soybean": "soybean",
    "squash": "squash", "raspberry": "raspberry", "rice": "rice", "ধান": "rice",
    "dhan": "rice", "paddy": "rice", "aman": "rice", "আমন": "rice",
    "wheat": "wheat", "গম": "wheat", "আঙুর": "grape", "সয়াবিন": "soybean",
    "লঙ্কা": "pepper", "মরিচ": "pepper", "সিমলা মরিচ": "pepper",
}


def _session():
    global _SESSION, _LABELS
    with _LOCK:
        if _SESSION is None:
            if not MODEL.is_file() or not CONFIG.is_file():
                raise RuntimeError("Run `npm run models` to install the leaf screening model.")
            import onnxruntime

            config = json.loads(CONFIG.read_text(encoding="utf-8"))
            id2label = config.get("id2label") or {}
            _LABELS = [id2label[str(index)] for index in range(len(id2label))]
            if len(_LABELS) != 38:
                raise RuntimeError("The leaf screening label file is invalid.")
            _SESSION = onnxruntime.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
        return _SESSION, _LABELS


def crop_of(label: str) -> str:
    lowered = label.casefold()
    for key, crop in _CROP_KEYS.items():
        if re.search(rf"(?<!\w){re.escape(key)}(?!\w)", lowered):
            return crop
    return ""


def healthy(label: str) -> bool:
    return label.casefold().startswith("healthy ")


def screen(image: Image.Image) -> dict:
    """Return top-3 predictions from the fixed label set, never free text."""
    session, labels = _session()
    image = ImageOps.fit(image.convert("RGB"), (224, 224), method=Image.Resampling.BILINEAR)
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    pixels = ((pixels - MEAN) / STD).transpose(2, 0, 1)[None, ...]
    with _LOCK:
        logits = session.run(None, {"pixel_values": pixels})[0][0]
    shifted = logits.astype(np.float64) - float(logits.max())
    probabilities = np.exp(shifted)
    probabilities /= probabilities.sum()
    order = np.argsort(probabilities)[::-1][:3]
    return {
        "predictions": [
            {"label": labels[i], "confidence": round(float(probabilities[i]), 4),
             "crop": crop_of(labels[i]), "healthy": healthy(labels[i])}
            for i in order
        ],
        "model": "MobileNetV2-PlantVillage-int8",
    }


def prepare(data: bytes) -> Image.Image:
    from .vision import prepare_photo

    image_bytes, _ = prepare_photo(data)
    return Image.open(BytesIO(image_bytes)).convert("RGB")


def advice(top: dict, crop: str, language: str) -> dict:
    """Safe, non-prescriptive interpretation of a screening result."""
    healthy_scan = bool(top.get("healthy"))
    model_crop = top.get("crop") or ""
    matches = bool(crop and model_crop and crop_of(crop) == model_crop.casefold())
    if not matches:
        text = _GUIDANCE["unmatched"]
    elif healthy_scan:
        text = _GUIDANCE["healthy"]
    else:
        text = _GUIDANCE["diseased"]
    return {
        "verdict": "looks_healthy" if healthy_scan and matches else "needs_check",
        "advice": text["bn" if language == "bn" else "en"],
        "cropMatch": matches,
        "note": "" if not model_crop or matches else (
            "The model's plant family does not clearly match this plot's crop. Treat this as an unverified hint."
            if language == "en" else "মডেলের গাছের ধরন এই জমির ফসলের সঙ্গে মেলেনি। এটি শুধু একটি অপ্রত্যাশিত ইঙ্গিত।"),
        "disclaimer": (
            "A photo cannot confirm a disease. Do not spray or change dose without a local extension worker's advice."
            if language == "en" else
            "ছবি দিয়ে রোগ নিশ্চিত করা যায় না। স্থানীয় কৃষি সহায়কের পরামর্শ ছাড়া স্প্রে বা মাত্রা বদলাবেন না।"),
    }
