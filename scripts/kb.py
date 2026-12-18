"""Build the local agronomy knowledge base from KissanAI's climate QA dataset.

The agent never memorises facts from a model here. It retrieves short, verbatim
question/answer pairs from this file and passes them to the adviser as untrusted
reference notes. Run once: `.venv\\Scripts\\python.exe scripts/kb.py`.
"""
from __future__ import annotations

import json
from pathlib import Path
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "src" / "server" / "data" / "agronomy_kb.json"
API = "https://datasets-server.huggingface.co/rows"
DATASET = "KissanAI/india-climate-qa-kb-v1"


def fetch(offset: int, length: int = 100) -> list[dict]:
    query = urllib.parse.urlencode({
        "dataset": DATASET,
        "config": "default",
        "split": "train",
        "offset": offset,
        "length": length,
    })
    request = urllib.request.Request(f"{API}?{query}", headers={"User-Agent": "foshole-sathi"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)["rows"]


def build() -> int:
    entries: list[dict] = []
    seen: set[str] = set()
    offset = 0
    while True:
        rows = fetch(offset)
        if not rows:
            break
        for row in rows:
            item = row.get("row", {})
            question = str(item.get("input") or "").strip()
            answer = str(item.get("output") or "").strip()
            if not question or not answer or question in seen:
                continue
            seen.add(question)
            entries.append({"q": question[:600], "a": answer[:2000]})
        offset += len(rows)
        print(f"retrieved {offset} rows", flush=True)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"saved {len(entries)} unique Q/A pairs to {TARGET.relative_to(ROOT)}")
    return len(entries)


if __name__ == "__main__":
    build()
