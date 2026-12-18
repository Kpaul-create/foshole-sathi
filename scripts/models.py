"""Fetch pinned CPU models once on the server. Verify the entire file before moving it."""
import hashlib
import os
from pathlib import Path
import urllib.request

DIR = Path(__file__).resolve().parents[1] / ".models"
FILES = {
    "qwen.gguf": (
        "Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf",
        "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db",
    ),
    "whisper.bin": (
        "ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin",
        "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
    ),
    "mobilenet-v3-small.onnx": (
        "onnxmodelzoo/mobilenet_v3_small_Opset17/resolve/9bf58cd4e8303aaf25c5e90e882d752d1cb83293/mobilenet_v3_small_Opset17.onnx",
        "9152343d120cf7b03b6b775a5fccd53813cc21891e376060a8edd2dfc0c35193",
    ),
    "plant-disease-int8.onnx": (
        "https://huggingface.co/onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX/resolve/main/onnx/model_int8.onnx",
        "40fa4e13b5e555c1a6f3819751400ad6f923a42cf932306042b8efb53eca20fc",
    ),
    "plant-disease-config.json": (
        "https://huggingface.co/onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX/resolve/main/config.json",
        "788c73ea910607b69dd2fa71e1fde2c7f01b27741c2caae4ae4e6ecb14c22fcc",
    ),
    "imagenet-classes.txt": (
        "https://raw.githubusercontent.com/pytorch/hub/c3beaae7d32fca2a23fec30aa7938ef5c9b6e5d5/imagenet_classes.txt",
        "1f386e0d1cb6e28b9c2dac651c3dea6801e98ad1b41a14ce6bb1a093d72069f5",
    ),
}


def verified(path, sha):
    if not path.is_file():
        return False
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest() == sha


def install():
    DIR.mkdir(exist_ok=True)
    for name, (remote, sha) in FILES.items():
        path = DIR / name
        if not verified(path, sha):
            print("Fetching", name, flush=True)
            part = path.with_suffix(".part")
            url = remote if remote.startswith("https://") else "https://huggingface.co/" + remote + "?download=true"
            with urllib.request.urlopen(url, timeout=120) as r, part.open("wb") as out:
                while chunk := r.read(1024 * 1024):
                    out.write(chunk)
            if not verified(part, sha):
                raise RuntimeError("Model checksum mismatch for " + name)
            os.replace(part, path)
        print(name, "verified")


if __name__ == "__main__":
    install()
