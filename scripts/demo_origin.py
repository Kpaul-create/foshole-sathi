"""Outbound-only ASGI connector for the Cloudflare demo. No public listening port."""
import asyncio
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import secrets
import sys
import ssl
import certifi

import aiohttp
import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
if sys.stderr is None:
    # pythonw has no console. Keep failure and request-ID logs private and bounded.
    (ROOT / ".data").mkdir(exist_ok=True)
    handler = RotatingFileHandler(ROOT / ".data" / "connector.log", maxBytes=2_000_000,
                                 backupCount=2, encoding="utf-8")
    logging.basicConfig(level=logging.INFO, handlers=[handler],
                        format="%(asctime)s %(levelname)s %(name)s %(message)s")
os.environ["SATHI_DATA_DIR"] = str(ROOT / ".data" / "public-demo")
os.environ["TELEGRAM_BOT_TOKEN"] = ""
os.environ["TELEGRAM_BOT_USERNAME"] = ""
os.environ["TELEGRAM_WEBHOOK_SECRET"] = ""
os.environ["OPENBLAS_NUM_THREADS"] = "1"
from server import app

HOST = os.environ.get("DEMO_HOST") or "foshole-sathi.kpaul-create.workers.dev"
path = ROOT / ".data" / "bridge.token"
if not path.exists():
    path.write_text(secrets.token_urlsafe(48), encoding="ascii")
log = logging.getLogger("demo")


async def serve_frame(socket, payload):
    meta, body = payload.split(b"\n", 1)
    request = json.loads(meta)
    target = request["path"]
    if not (target == "/health" or target.startswith("/api/")) or target.startswith("/api/telegram"):
        return
    headers = {"Content-Type": request["type"]}
    if request.get("token"):
        headers["Cookie"] = "sathi_session=" + request["token"]
    result = {"id": request["id"], "type": "application/json", "status": 500}
    data = b'{"error":"server_error"}'
    try:
        # A fresh client prevents a shared cookie jar between farmers.
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),
                                     base_url=f"https://{HOST}") as client:
            r = await client.request(request["method"], target, headers=headers, content=body)
            result.update(status=r.status_code, type=r.headers.get("content-type", "application/json"),
                          cookie=r.headers.get("set-cookie"))
            data = r.content
    except Exception as error:
        log.error("API failure %s %s", target.partition("?")[0], type(error).__name__)
    if not socket.closed:
        await socket.send_bytes(json.dumps(result).encode() + b"\n" + data)


async def main():
    async with app.router.lifespan_context(app), aiohttp.ClientSession() as client:
        tasks = set()
        while True:
            try:
                async with client.ws_connect(
                    f"wss://{HOST}/_origin", headers={"X-Sathi-Origin": path.read_text().strip()},
                    heartbeat=22, max_msg_size=7 * 1024 * 1024,
                    ssl=ssl.create_default_context(cafile=certifi.where()),
                ) as ws:
                    log.info("Connected to https://%s", HOST)
                    async for frame in ws:
                        if frame.type == aiohttp.WSMsgType.BINARY:
                            task = asyncio.create_task(serve_frame(ws, frame.data))
                            tasks.add(task)
                            task.add_done_callback(tasks.discard)
            except (aiohttp.ClientError, TimeoutError, OSError, ConnectionError) as exc:
                log.warning("Reconnecting after %s (%s)", type(exc).__name__, getattr(exc, "status", ""))
            await asyncio.sleep(4)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as error:
        log.critical("Startup failed (%s). Verify the network, account and Geniffy request log.", type(error).__name__)
        raise
