from io import BytesIO

import numpy as np
from PIL import Image
import pillow_heif

from src.server import vision


def _encoded(image, format):
    output = BytesIO()
    if format == "HEIF":
        pillow_heif.from_pillow(image).save(output)
    else:
        image.save(output, format=format, quality=80)
    return output.getvalue()


def test_accepts_avif_and_heic_and_normalizes_to_jpeg(monkeypatch):
    monkeypatch.setattr(vision, "classify_image", lambda _: {
        "category": "plant", "label": "leaf", "confidence": 0.9,
    })
    pixels = np.random.default_rng(42).integers(0, 256, (256, 256, 3), dtype=np.uint8)
    image = Image.fromarray(pixels)

    for format in ("AVIF", "HEIF"):
        encoded = _encoded(image, format)
        assert len(encoded) >= 1024
        jpeg, guess = vision.prepare_photo(encoded)

        assert Image.open(BytesIO(jpeg)).format == "JPEG"
        assert guess["label"] == "leaf"


def test_accepts_large_valid_images_under_the_server_limit(monkeypatch):
    monkeypatch.setattr(vision, "classify_image", lambda _: {
        "category": "other", "label": "test", "confidence": 0.5,
    })
    pixels = np.random.default_rng(42).integers(0, 256, (1800, 1800, 3), dtype=np.uint8)
    image = Image.fromarray(pixels)
    encoded = _encoded(image, "PNG")
    assert 8_000_000 < len(encoded) < vision.MAX_PHOTO_BYTES

    jpeg, _ = vision.prepare_photo(encoded)

    assert Image.open(BytesIO(jpeg)).format == "JPEG"
