from __future__ import annotations

import os
from pathlib import Path
import sys
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/set-telegram-webhook.py https://host/api/telegram/webhook")
    webhook_url = sys.argv[1]
    if urlparse(webhook_url).scheme != "https":
        raise ValueError("Telegram webhooks require an HTTPS URL.")
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    secret = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
    if not token or not secret:
        raise RuntimeError("Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in .env.")
    response = httpx.post(
        f"https://api.telegram.org/bot{token}/setWebhook",
        json={"url": webhook_url, "secret_token": secret, "allowed_updates": ["message"]},
        timeout=20,
        trust_env=False,
    )
    response.raise_for_status()
    if not response.json().get("ok"):
        raise RuntimeError("Telegram did not accept the webhook configuration.")
    print("Telegram webhook configured.")


if __name__ == "__main__":
    main()
