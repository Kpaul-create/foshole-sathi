from __future__ import annotations

from contextlib import asynccontextmanager, contextmanager
from io import BytesIO
import asyncio
import hmac
import json
import logging
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.gzip import GZipMiddleware
import edge_tts
import httpx

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

from src.memory.memory import forget, recall, remember
from src.server.accounts import ConsentTickets, Login, Problem
from src.server.adviser import suggest
from src.server.agent import answer as agent_answer, retrieve as retrieve_knowledge
from src.server.disease import advice as scan_advice, prepare as prepare_scan, screen as screen_leaf
from src.server.diary import focused_slot, recover_pending, inspect, report_stage, sentence, turn
from src.server.farm_store import FarmStore
from src.server.fuel import plan
from src.server.mandi import CROPS, trade
from src.server.plot_tools import (save_preview, clear_previews, conditions, enriched_context, growing_info, local_answer, named_plot,
                                   owned_slot, saved_plan, summary)
from src.server.language import done
from src.server.language import issue_text_consent, small_talk, speech_voice, transcribe, yes
from src.server.probe import prove_connection
from src.server.soil import interpret as soil_interpret, validate as soil_validate
from src.server.trace import CallLog
from src.server.vision import MAX_PHOTO_BYTES, prepare_photo
from src.server.weather import forecast as weather_forecast

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
log = logging.getLogger("farm")
DATA = Path(os.getenv("SATHI_DATA_DIR") or ROOT / ".data").resolve()
accounts = Login(DATA)
farms = FarmStore(DATA / "farm.sqlite3", DATA / "crop-photos")
calls = CallLog()
consent_tickets = ConsentTickets()


def describe(state: dict, language="bn") -> str:
    """Return a single spoken task. During a warning each plot can be replayed separately."""
    if language == "en":
        return describe_english(state)
    step = state["step"]
    field = state.get("field") or {}
    plot = field.get("name", "জমি")
    crop = field.get("crop", "ফসল")
    problem = state.get("problem") or {}
    words = problem.get("words", "পাতায় দাগ")
    completed = state.get("applied") or {}
    action = {
        "approved_spray": "কৃষি সহায়কের অনুমোদিত স্প্রে করার",
        "spray": "স্প্রে করার",
        "adviser": "কৃষি সহায়ককে পাতাটি দেখানোর",
    }.get(completed.get("action"), "কাজটি করার")
    latest = state.get("events", [])[-1] if state.get("events") else None

    if step == "warning":
        tasks = {
            "young": "চারার জমিতে রোপণের কাজ",
            "growing": "বাড়ন্ত গাছের খুঁটি বাঁধার কাজ",
            "flower": "ফুল আসা গাছে পরিচর্যার কাজ",
            "ripe": "পাকা ফসল কাটার কাজ",
        }
        state["warningSteps"] = [
            {"slot": item["slot"], "reply": (
                f"ঘূর্ণিঝড়ের সতর্কতা। আপনার {item['name']} জমির ফসল {item['crop']}। "
                f"গাছের অবস্থা আপনি বলেছেন, {item['stage']}। "
                f"{tasks[item['stageCode']]} এখন বন্ধ রাখুন। সরকারি নির্দেশ মেনে নিরাপদ আশ্রয়ে থাকুন। "
                "বাতাস থেমে গেলেও প্রশাসন নিরাপদ না বলা পর্যন্ত মাঠে যাবেন না।"
            )} for item in state["fields"]
        ]
        return next(entry["reply"] for entry in state["warningSteps"] if entry["slot"] == field["slot"])
    if step == "hit":
        return (
            "প্রশাসন বিপদ কেটে যাওয়ার কথা জানিয়েছে বলে আপনি নিশ্চিত করেছেন। "
            "আজ নিরাপদ জায়গা থেকেই কোন জমির কী ক্ষতি দেখেছেন বলুন। "
            "একবারে একটি জমি বেছে নিন। ক্ষতি না হলে সেই জমির পাশে ঠিক চিহ্নে চাপ দিন।"
        )
    if step == "due":
        return (f"আপনার {plot} জমিতে {crop} ফসলের কথা মনে আছে। আপনি বলেছিলেন, {words}। "
                f"{action} পর আপনার কথা ছিল, {completed['words']}। "
                "দশ দিনের খোঁজ নেওয়ার সময় হয়েছে। আজ বলুন, পাতার দাগ কমেছে, একই আছে, না বেড়েছে?")
    if step == "wait":
        return (f"আপনার {plot} জমিতে {crop} ফসলে {action} খবর রাখা হয়েছে। "
                f"আপনার কথায়, {completed['words']}। "
                "এই কাজের দশ দিন পরে এই জমির পাতার অবস্থা আমাকে জানাবেন। "
                "তখন আমি নিজেই আগের দাগের কথা মনে করিয়ে দেব।")
    if step == "setup":
        return ("শুরুতে আজ আপনার একটি জমির কথা বলুন। জমির নাম, ফসল আর বোনার সময় আপনি যেভাবে বলেন, "
                "সেইভাবেই বলবেন। প্রতিটি ছবির পাশে মাইক্রোফোনে চাপ দিলে আমি শুনব। "
                "নির্দেশ শুনতে পাশের স্পিকারের ছবিতে চাপ দিন।")
    if step == "spots":
        return (f"আপনি বলেছেন, {words}। জমির নাম {plot}, ফসলের নাম {crop}। "
                "শুধু দাগ দেখে রোগ চেনা যায় না। আজ একটি আক্রান্ত পাতা স্থানীয় কৃষি সহায়ককে দেখান। "
                "ওঁর অনুমোদন ছাড়া স্প্রে করবেন না। কাজটি হয়ে গেলে বলবেন, করেছি।")
    if step == "pests":
        return (f"{plot} জমিতে {crop} নিয়ে আপনি বলেছেন, {words}। শুধু এই কথা শুনে পোকা চেনা যায় না। "
                "আজ আক্রান্ত পাতার একটি ছবি স্থানীয় কৃষি সহায়ককে দেখান। "
                "তাঁর পরামর্শ ছাড়া নিজের অনুমানে কোনো কীটনাশক ব্যবহার করবেন না।")
    if step == "water":
        return (f"আপনি বলেছেন, {words}। আপনার {plot} জমিতে {crop} আছে। "
                "আজ নিরাপদ জায়গা থেকে জমির জলের অবস্থার কথা স্থানীয় কৃষি সহায়ককে ফোনে জানান। "
                "জল কতটা জমেছে বুঝতে জলে নামার বা ঝুঁকি নিয়ে মাঠে যাওয়ার দরকার নেই।")
    if step == "dry":
        return (f"আপনার {plot} জমিতে {crop} নিয়ে আপনি বলেছেন, {words}। "
                "আজ নিরাপদ হলে গাছের গোড়ার কাছে মাটি ভেজা আছে কি না একবার দেখুন। "
                "শুধু ওপরের মাটি শুকনো দেখেই গাছের কতটা জল চাই তা বোঝা যায় না।")
    if step == "better":
        return (f"আপনার {plot} জমিতে {crop} ফসলে দাগ কমেছে বলে জানিয়েছেন। এই খবরটি আজকের তারিখে রেখেছি। "
                "দুই দিন পরে নিরাপদ হলে নতুন পাতায় দাগ আছে কি না একবার দেখুন। "
                "তখন আগের দাগের সঙ্গে মিলিয়ে বোঝা সহজ হবে।")
    if step == "check":
        return (f"{plot} জমির {crop} ফসলের পাতায় দাগ কমেছিল বলে আপনি জানিয়েছিলেন। "
                "নতুন পাতার খবর নেওয়ার সময় হয়েছে। আজ নিরাপদ জায়গা থেকে নতুন পাতায় কোনো দাগ দেখতে পাচ্ছেন কি না বলুন। "
                "আগের কথাগুলো আবার বলতে হবে না।")
    if step in {"same", "worse"}:
        result = "একই আছে" if step == "same" else "বেড়েছে"
        return (f"আপনার {plot} জমিতে {crop} ফসলের পাতায় দাগ {result} বলে জানিয়েছেন। "
                "আজই আগের কাজ আর এখনকার অবস্থার কথা স্থানীয় কৃষি সহায়ককে ফোনে জানান। "
                "এই খাতায় দুটো খবরই আছে। নিজের অনুমানে স্প্রে করবেন না।")
    if step == "damage":
        return (f"ঝড়ে আপনার {plot} জমির {crop} ফসলের ক্ষতির কথা আজকের তারিখে রাখা হয়েছে। "
                "আজ নিরাপদ জায়গা থেকে স্থানীয় কৃষি সহায়ককে ফোনে ক্ষতির খবর দিন। "
                "এই খবর দেওয়ার জন্য ঝুঁকি নিয়ে মাঠে যেতে হবে না।")
    if step == "undamaged":
        return (f"আপনি জানিয়েছেন, {plot} জমিতে {crop} ফসলে ক্ষতি দেখেননি। আপনার কথাটি আজকের তারিখে রেখেছি। "
                "আজ স্থানীয় প্রশাসনের পরের আবহাওয়ার খবর শুনুন। "
                "ঝড়ের পরে ভাঙা গাছ বা ছেঁড়া তারের জন্য মাঠে বিপদ থাকতে পারে।")
    if (step == "listen" and latest and latest["kind"] == "inventory"
            and latest["slot"] == field["slot"] and latest["date"] == state["day"]):
        return (f"{plot} জমির মজুত নিয়ে আপনি বলেছেন, {latest['words']}। "
                "আপনার কথাটি নিজের ভাষায় রেখে দিয়েছি। আজ সন্ধ্যায় মজুতের পরিমাণ একবার মিলিয়ে নিন। "
                "মজুতের ছবিতে চাপ দিলে আপনার আগের কথা আবার শুনতে পাবেন।")
    if step == "listen":
        return (f"আপনার {plot} জমির ফসল {crop}। আজ এই জমিতে কী দেখছেন, নিজের ভাষায় বলুন। "
                "যেমন পাতায় কোনো দাগ আছে কি না, পোকা দেখেছেন কি না, বা জমিতে জল জমেছে কি না। "
                "মাইক্রোফোনে চাপ দিলে আমি শুনব।")
    return (f"আপনার {plot} জমির কথাটি পুরো বুঝতে পারিনি। আজ আর একবার ধীরে বলুন, কী দেখছেন। "
            "পাতার রং, দাগ বা পোকা নিয়ে নিজের ভাষায় বলতে পারেন। "
            "আপনার বলা জমির নাম আর ফসলের নাম আগেই মনে রাখা আছে।")


def describe_english(state: dict) -> str:
    step = state["step"]
    field = state.get("field") or {}
    plot = field.get("name", "your plot")
    crop = field.get("crop", "your crop")
    problem = state.get("problem") or {}
    words = problem.get("words", "spots on the leaves")
    completed = state.get("applied") or {}
    action = {
        "approved_spray": "using the spray approved by the farm adviser",
        "spray": "spraying the crop",
        "adviser": "showing an affected leaf to the farm adviser",
    }.get(completed.get("action"), "completing the task")
    latest = state.get("events", [])[-1] if state.get("events") else None

    if step == "warning":
        tasks = {
            "young": "transplanting seedlings",
            "growing": "checking plant supports",
            "flower": "tending the flowering plants",
            "ripe": "harvesting the ripe crop",
        }
        state["warningSteps"] = [
            {"slot": item["slot"], "reply": (
                f"Cyclone warning. On {item['name']} you grow {item['crop']}. "
                f"You described the stage as “{item['stage']}”. "
                f"Put off {tasks[item['stageCode']]} now. Follow official shelter or evacuation "
                "instructions until the authorities give the all-clear, even if the wind drops."
            )} for item in state["fields"]
        ]
        return next(entry["reply"] for entry in state["warningSteps"] if entry["slot"] == field["slot"])
    if step == "hit":
        return ("You confirmed the official all-clear. From a safe place today, tell me what damage "
                "you saw on each plot, one at a time. Use the check mark if you saw no damage.")
    if step == "due":
        return (f"On {plot}, where you grow {crop}, you reported “{words}”. "
                f"After {action}, you said “{completed['words']}”. "
                "It is time for the ten-day check. Today, tell me whether the spots are better, the same or worse.")
    if step == "wait":
        return (f"I saved what you said about {action} on {plot}, where you grow {crop}. "
                f"Your words were “{completed['words']}”. Ten days after that action, tell me how the leaves look.")
    if step == "setup":
        return ("Add one plot today with the names you use for the field, the crop and the season. "
                "Tap the small microphone beside each picture to speak and the speaker to hear instructions.")
    if step == "spots":
        return (f"You said “{words}” on {plot}, where you grow {crop}. "
                "Show one affected leaf to a local farm adviser today. Spots alone cannot identify the cause. "
                "Only use a spray with the adviser's approval.")
    if step == "pests":
        return (f"You said “{words}” on {plot}, where you grow {crop}. "
                "Today, show a photo of one affected leaf to a local farm adviser. "
                "A description alone cannot identify the insect.")
    if step == "water":
        return (f"You said “{words}” on {plot}, where you grow {crop}. "
                "From a safe location, call your local farm adviser about the water level today. "
                "You do not need to enter the floodwater.")
    if step == "dry":
        return (f"You said “{words}” on {plot}, where you grow {crop}. "
                "If it is safe today, check whether the soil near the roots is moist. "
                "A dry surface alone cannot tell you how much water the crop needs.")
    if step == "better":
        return (f"You said the spots have improved on {plot}, where you grow {crop}. "
                "In two days, if it is safe, check the new leaves for spots. I have saved today's observation for comparison.")
    if step == "check":
        return (f"You reported fewer spots on {plot}, where you grow {crop}. "
                "Today, if it is safe, tell me whether the new leaves have any spots. You do not need to repeat the earlier report.")
    if step in {"same", "worse"}:
        result = "have not changed" if step == "same" else "have increased"
        return (f"You reported that the spots on {plot}, where you grow {crop}, {result}. "
                "Today, call your farm adviser with the earlier action and the latest change. Both are in this diary.")
    if step == "damage":
        return (f"I saved the storm damage you reported on {plot} with today's date. "
                "From a safe place today, call the local farm adviser about the damage. There is no need to visit the field to do that.")
    if step == "undamaged":
        return (f"You reported no visible damage on {plot} today. Listen to the next official weather bulletin today. "
                "Fallen trees and loose wires can remain dangerous even after a storm.")
    if (step == "listen" and latest and latest["kind"] == "inventory"
            and latest["slot"] == field["slot"] and latest["date"] == state["day"]):
        return (f"Your supply note for {plot} says “{latest['words']}”. "
                "This evening, compare that quantity with what you have in storage. You can hear the original note again in your diary.")
    if step == "listen":
        return (f"Tell me what you see today on {plot}, where you grow {crop}. "
                "You can describe spots on leaves, insects, standing water or dry soil in your own words. Tap the microphone to speak.")
    return f"I could not understand that report on {plot}. Please describe what you see again today, slowly, in your own words."


@asynccontextmanager
async def lifespan(_: FastAPI):
    global telegram_task
    if not os.getenv("GENIFFY_API_KEY", "").strip():
        raise RuntimeError("FATAL: GENIFFY_API_KEY is missing. Set it in .env before startup.")
    prove_connection()
    telegram_task = None
    if os.getenv("TELEGRAM_BOT_TOKEN", "").strip() and os.getenv("TELEGRAM_BOT_USERNAME", "").strip():
        telegram_task = asyncio.create_task(telegram_poll(), name="telegram-long-poll")
    try:
        yield
    finally:
        if telegram_task is not None:
            telegram_task.cancel()
            try:
                await telegram_task
            except asyncio.CancelledError:
                pass


app = FastAPI(title="Foshole Sathi", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)
telegram_task = None


@app.middleware("http")
async def private_responses(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.exception_handler(Problem)
def handle_problem(_: Request, exc: Problem):
    return JSONResponse({"error": exc.key}, status_code=exc.status)


def account_from(request: Request):
    token = request.cookies.get("sathi_session")
    accounts.check_tab(token, request.headers.get("X-Sathi-Session"))
    uid = accounts.authenticate(token)
    if not uid:
        raise Problem("signed_out", 401)
    return accounts.get(uid)


def public_photo(photo):
    return {key: photo[key] for key in (
        "id", "plot_slot", "plot_name", "crop", "season", "stage", "caption",
        "model_category", "model_label", "confidence", "created_at",
    )}


def bot_token():
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    if not token:
        raise Problem("telegram_unconfigured", 503)
    return token


MENU = [[{"text": "📔 Field note"}, {"text": "📦 Stores"}],
        [{"text": "🌱 My plots"}, {"text": "🤖 Agent"}],
        [{"text": "🌤 Today"}, {"text": "🗣 Language"}],
        [{"text": "🌪 Cyclone warning"}, {"text": "❓ Help"}]]

COMMANDS = (
    "Commands\n"
    "/start - link the bot or open the agent\n"
    "/plots - every plot with its records and advice\n"
    "/recap - weather, next step and open task\n"
    "/ask <question> - ask the agent\n"
    "/agent - send the next message to the agent\n"
    "/report - record a field activity\n"
    "/stock - record supplies\n"
    "/lang bn|en - change the reply language\n"
    "/help - this list\n"
    "You can also send a leaf photo or a voice note at any time."
)


def telegram_keyboard(language="bn"):
    return {"keyboard": MENU, "resize_keyboard": True, "is_persistent": True}


async def telegram_reply(chat_id, text, language="bn"):
    token = bot_token()
    keyboard = telegram_keyboard(language)
    async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
        sent = await client.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={"chat_id": chat_id, "text": text, "reply_markup": keyboard},
        )
        sent.raise_for_status()
        if not sent.json().get("ok"):
            raise RuntimeError("Telegram did not accept the reply text")
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as output:
            audio_path = Path(output.name)
        try:
            voice_name = speech_voice(text, language)
            await edge_tts.Communicate(text, voice_name, rate="-10%").save(str(audio_path))
            with audio_path.open("rb") as audio_file:
                audio = await client.post(
                    f"https://api.telegram.org/bot{token}/sendAudio",
                    data={"chat_id": str(chat_id), "title": "ফসল সাথীর কথা"},
                    files={"audio": ("foshole-sathi.mp3", audio_file, "audio/mpeg")},
                )
            audio.raise_for_status()
            if not audio.json().get("ok"):
                raise RuntimeError("Telegram did not accept the reply audio")
        except Exception as exc:
            log.error("Telegram audio reply failed (%s); text reply was delivered",
                      type(exc).__name__)
        finally:
            audio_path.unlink(missing_ok=True)


def decode_telegram_voice(data):
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("Install ffmpeg on the server to transcribe Telegram voice notes.")
    result = subprocess.run(
        [ffmpeg, "-v", "error", "-i", "pipe:0", "-t", "20", "-f", "s16le", "-ac", "1",
         "-ar", "16000", "pipe:1"],
        input=data, capture_output=True, check=True, timeout=30,
    )
    return transcribe(result.stdout, "bn")


async def telegram_voice_text(message, token):
    voice = message.get("voice")
    if not voice:
        return message.get("text", "")
    async with httpx.AsyncClient(timeout=25, trust_env=False) as client:
        file_response = await client.get(
            f"https://api.telegram.org/bot{token}/getFile",
            params={"file_id": voice["file_id"]},
        )
        file_response.raise_for_status()
        result = file_response.json()
        if not result.get("ok"):
            raise RuntimeError("Telegram could not provide the voice note")
        file_path = result["result"]["file_path"]
        audio_response = await client.get(f"https://api.telegram.org/file/bot{token}/{file_path}")
        audio_response.raise_for_status()
        if len(audio_response.content) > 20_000_000:
            raise Problem("audio", 413)
    return await asyncio.to_thread(decode_telegram_voice, audio_response.content)


def saved_step(account):
    slots = sorted({entry["slot"] for entry in account.index if entry["kind"] == "profile"})
    fields = [{"slot": slot} for slot in slots]
    return report_stage(account, fields, account.index)[0]


def state_for(account, publish, *, context=False, language="bn"):
    state = inspect(account, publish, context=context)
    state["reply"] = describe(state, language)
    return state


@app.get("/api/session")
def session(request: Request):
    try:
        account = account_from(request)
    except Problem as exc:
        if exc.status == 401:
            return {"signedIn": False}
        raise
    with accounts.lock(account.uid):
        recover_pending(accounts, account.uid, calls.for_user(account.uid))
        account = accounts.get(account.uid)
        language = farms.profile(account.uid)["language"]
        state = state_for(account, calls.for_user(account.uid), language=language)
        bootstrap = {"farm": _public_profile(farms.profile(account.uid)),
                     "geometry": farms.geometry(account.uid), "tasks": farms.tasks(account.uid)}
    return {"signedIn": True, "sessionTag": accounts.tab_tag(request.cookies["sathi_session"]),
            "language": language, "bootstrap": bootstrap, **state}


@app.get("/api/changes")
def changes(request: Request):
    current = account_from(request)
    return {"version": current.version, "day": current.day.isoformat(),
            "language": farms.profile(current.uid)["language"],
            "boundaries": {str(slot): row["updatedAt"] for slot, row in farms.geometry(current.uid).items()}}


@app.post("/api/onboard")
async def onboard(request: Request, response: Response):
    if accounts.authenticate(request.cookies.get("sathi_session")):
        raise Problem("signed_in", 409)
    payload = await request.json()
    ticket = payload.get("consentToken") if isinstance(payload, dict) else None
    if not consent_tickets.consume(ticket):
        raise Problem("consent")
    account = accounts.create()
    token = accounts.register(account)
    response.set_cookie("sathi_session", token, httponly=True, samesite="lax",
                        secure=request.url.scheme == "https", max_age=90 * 86400, path="/")
    log.info("Test farmer account created after explicit consent")
    return {"signedIn": True, "consent": True, "sessionTag": accounts.tab_tag(token)}


@app.post("/api/consent")
async def text_consent(request: Request):
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > 1024:
        raise Problem("consent", 413)
    payload = await request.json()
    if not isinstance(payload, dict):
        raise Problem("consent")
    ticket = issue_text_consent(consent_tickets, payload.get("answer"), payload.get("language"))
    return {"consentToken": ticket}


@app.post("/api/transcribe")
async def speech_to_text(request: Request, purpose: str = "report", language: str = "bn"):
    if purpose not in ("consent", "report") or language not in ("bn", "en"):
        raise Problem("invalid")
    if purpose != "consent":
        account_from(request)
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > 640_000:
        raise Problem("audio", 413)
    pcm = await request.body()
    if len(pcm) > 640_000:
        raise Problem("audio", 413)
    text = await asyncio.to_thread(transcribe, pcm, language)
    ticket = consent_tickets.issue() if purpose == "consent" and yes(text) else None
    return {"text": text, "consentToken": ticket}


@contextmanager
def _farm_account(request):
    """Run on a worker. Recheck login after acquiring the same lock as Forget me."""
    account = account_from(request)
    with accounts.lock(account.uid):
        current = account_from(request)
        if current.uid != account.uid:
            raise Problem("signed_out", 401)
        yield current


def _public_profile(profile):
    return {key: value for key, value in profile.items() if key != "uid"}


@app.get("/api/farm")
def farm_profile(request: Request):
    with _farm_account(request) as account:
        return _public_profile(farms.profile(account.uid))


@app.patch("/api/farm")
def change_language(request: Request, payload: dict):
    if set(payload) != {"language"}:
        raise Problem("invalid")
    with _farm_account(request) as account:
        return _public_profile(farms.change_language(account.uid, payload["language"]))


@app.put("/api/farm")
def update_farm_profile(request: Request, payload: dict):
    with _farm_account(request) as account:
        def sync_area(value, unit, words):
            area = words or (f"{value} {unit}" if value else "")
            statement = f"land size: {area}" if area else "I removed the saved land-size details"
            note = sentence(account.day.isoformat(), statement, "the farmer's farm")
            previous = farms.memory_source(account.uid, "land-size")
            saved = remember(account.uid, note, record="land-size-" + uuid.uuid5(
                uuid.NAMESPACE_URL, note).hex[:20], previous=previous,
                publish=calls.for_user(account.uid))
            return saved

        return _public_profile(farms.save_profile(account.uid, payload, on_area_change=sync_area))


@app.get("/api/inventory")
def inventory(request: Request):
    with _farm_account(request) as account:
        return {"items": farms.inventory(account.uid)}


def _stock_note(account, item_id, words):
    publish = calls.for_user(account.uid)
    state = inspect(account, publish, cue=words)
    plot = state["field"]["name"] if state["field"] else "the farmer's farm"
    note = sentence(account.day.isoformat(), words, plot)
    previous = farms.memory_source(account.uid, f"inventory-{item_id}")
    record = f"stock-{item_id}-" + uuid.uuid5(uuid.NAMESPACE_URL, note).hex[:20]
    return remember(account.uid, note, record=record, previous=previous, publish=publish)


@app.post("/api/inventory")
@app.put("/api/inventory/{item_id}")
def save_inventory(request: Request, payload: dict, item_id: str | None = None):
    # Only the PUT route accepts an item ID.
    if request.method == "POST" and item_id is not None:
        raise Problem("invalid")
    with _farm_account(request) as account:
        return farms.save_inventory(
            account.uid, payload, item_id,
            before_save=lambda key, text: _stock_note(account, key, text),
        )


@app.delete("/api/inventory/{item_id}")
def remove_inventory(item_id: str, request: Request):
    with _farm_account(request) as account:
        item = next((row for row in farms.inventory(account.uid) if row["id"] == item_id), None)
        if item is None:
            raise Problem("inventory_not_found", 404)
        if farms.memory_source(account.uid, f"inventory-{item_id}"):
            _stock_note(account, item_id, f"removed {item['item']} from inventory")
        farms.delete_inventory(account.uid, item_id)
    return {"deleted": True}


@app.get("/api/photos")
def crop_photos(request: Request, slot: int | None = None, season: str | None = None):
    with _farm_account(request) as account:
        return {"photos": [
            {**public_photo(photo), "url": f"/api/photos/{photo['id']}/image"}
            for photo in farms.photos(account.uid, slot=slot, season=season)
        ]}


@app.post("/api/photos")
def add_crop_photo(
    request: Request,
    file: UploadFile = File(...),
    slot: int = Form(...),
    caption: str = Form(""),
):
    account = account_from(request)
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > MAX_PHOTO_BYTES + 256_000:
        raise Problem("photo_size", 413)
    data = file.file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise Problem("photo_size", 413)
    # Image inference can be slow. No lock or writes while it runs. A deleted account
    # or changed plot must not acquire a new journal or orphaned photo afterwards.
    image_bytes, guess = prepare_photo(data)
    with _farm_account(request) as current:
        if account.uid != current.uid or account.version != current.version:
            raise Problem("stale", 409)
        publish = calls.for_user(current.uid)
        state = inspect(current, publish, cue=caption or "Recall my current fields")
        field = next((item for item in state["fields"] if item["slot"] == slot), None)
        if field is None:
            raise Problem("field")

        def sync_caption(photo_id, words):
            note = sentence(current.day.isoformat(), words, field["name"])
            remember(current.uid, note, record=f"photo-{photo_id}", publish=publish)

        photo = farms.save_photo(
            current.uid, slot=slot, plot_name=field["name"], crop=field["crop"],
            season=field["season"], stage=field["stage"], caption=caption,
            image_bytes=image_bytes, guess=guess, before_save=sync_caption,
        )
    return {**public_photo(photo), "url": f"/api/photos/{photo['id']}/image"}


@app.get("/api/photos/{photo_id}/image")
def crop_photo_image(photo_id: str, request: Request):
    with _farm_account(request) as account:
        path = farms.photo_path(account.uid, photo_id)
        return Response(path.read_bytes(), media_type="image/jpeg", headers={"Cache-Control": "no-store"})


def _prepare_question(request, payload):
    with _farm_account(request) as account:
        if type(payload) is not dict:
            raise Problem("invalid")
        question = payload.get("question")
        profile = farms.profile(account.uid)
        language = payload.get("language", profile["language"])
        if not isinstance(question, str) or not question.strip() or len(question) > 1200:
            raise Problem("question")
        if not isinstance(language, str) or language not in {"bn", "en"}:
            raise Problem("language")
        if not profile["gemini_allowed"]:
            raise Problem("gemini_consent", 403)
        if not os.getenv("GEMINI_API_KEY", "").strip():
            raise Problem("gemini_unconfigured", 503)
        publish = calls.for_user(account.uid)
        state = inspect(account, publish, cue=question, include_briefing=True)
        plot = state["field"]["name"] if state["field"] else "the farmer's farm"
        note = sentence(account.day.isoformat(), question, plot)
        record = "question-" + uuid.uuid5(uuid.NAMESPACE_URL, note).hex
        remember(account.uid, note, record=record, publish=publish)
        farm_context = {
            "memory": state["briefing"],
            "farm": {
                "land": {key: profile[key] for key in ("area_value", "area_unit", "area_words")},
                "plots": state["fields"],
                "recent_diary": state["events"][-12:],
                "inventory": farms.inventory(account.uid),
                "photo_observations": [
                    {key: photo[key] for key in (
                        "plot_name", "crop", "season", "stage", "caption",
                        "model_category", "model_label", "confidence", "created_at",
                    )}
                    for photo in farms.photos(account.uid)
                ],
            },
        }
        return question, language, farm_context


@app.post("/api/ask")
async def ask_adviser(request: Request):
    args = await asyncio.to_thread(_prepare_question, request, await request.json())
    return await suggest(*args)


@app.get("/api/memories")
def memories(request: Request):
    account = account_from(request)
    with accounts.lock(account.uid):
        language = farms.profile(account.uid)["language"]
        return state_for(accounts.get(account.uid), calls.for_user(account.uid), context=True, language=language)


@app.get("/api/memory-log")
def memory_log(request: Request, after: int = 0):
    account = account_from(request)
    return {"calls": calls.since(account.uid, after)}


@app.post("/api/turn")
def act(request: Request, payload: dict):
    if not isinstance(payload, dict) or payload.get("language", "bn") not in ("bn", "en"):
        raise Problem("invalid")
    with _farm_account(request) as account:
        recover_pending(accounts, account.uid, calls.for_user(account.uid))
        current = accounts.get(account.uid)
        updated = turn(current, payload, calls.for_user(account.uid), stage=accounts.stage)
        accounts.save(current)
        updated["version"] = current.version
        language = payload.get("language")
        if language not in {"bn", "en"}:
            language = farms.profile(account.uid)["language"]
        updated["reply"] = describe(updated, language)
        updated["language"] = language
    return updated


@app.post("/api/forget")
def forget_me(request: Request, response: Response):
    with _farm_account(request) as account:
        forget(account.uid, publish=calls.for_user(account.uid))
        farms.forget(account.uid)
        accounts.delete(account.uid)
        clear_previews(account.uid)
        calls.clear(account.uid)
    response.delete_cookie("sathi_session", path="/", httponly=True, samesite="lax")
    return {"forgotten": True}


@app.post("/api/private-code")
def private_code(request: Request):
    with _farm_account(request) as account:
        return {"code": accounts.new_private_code(account.uid)}


@app.post("/api/recover")
def recover_session(request: Request, response: Response, payload: dict):
    if request.cookies.get("sathi_session") and accounts.authenticate(request.cookies["sathi_session"]):
        raise Problem("signed_in", 409)
    token = accounts.recover_session(payload.get("code"))
    response.set_cookie("sathi_session", token, httponly=True, samesite="lax",
                        secure=request.url.scheme == "https", max_age=90 * 86400, path="/")
    return {"signedIn": True, "sessionTag": accounts.tab_tag(token)}


@app.post("/api/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get("sathi_session")
    accounts.check_tab(token, request.headers.get("X-Sathi-Session"))
    if token:
        accounts.logout(token)
    response.delete_cookie("sathi_session", path="/", httponly=True, samesite="lax")
    return {"signedOut": True}


@app.post("/api/telegram/link")
def telegram_link(request: Request):
    account = account_from(request)
    token = bot_token()
    username = os.getenv("TELEGRAM_BOT_USERNAME", "").strip().removeprefix("@")
    if not username:
        raise Problem("telegram_unconfigured", 503)
    return {"code": accounts.issue_code(account.uid), "bot": f"https://t.me/{username}",
            "expiresIn": 600}


async def telegram_poll():
    token = bot_token()
    url = f"https://api.telegram.org/bot{token}"
    async with httpx.AsyncClient(timeout=35, trust_env=False) as client:
        try:
            info = await client.get(f"{url}/getWebhookInfo")
            info.raise_for_status()
            webhook = info.json()
            if not webhook.get("ok"):
                raise RuntimeError("Telegram did not return webhook status")
            if webhook["result"].get("url"):
                log.info("Telegram webhook is configured; local long polling is disabled")
                return
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.error("Could not check Telegram webhook status (%s); polling will retry",
                      type(exc).__name__)
            await asyncio.sleep(5)

        log.info("Telegram webhook is unset; starting long polling")
        offset = None
        while True:
            try:
                params = {"timeout": 25, "allowed_updates": json.dumps(["message"])}
                if offset is not None:
                    params["offset"] = offset
                response = await client.get(f"{url}/getUpdates", params=params)
                response.raise_for_status()
                payload = response.json()
                if not payload.get("ok") or not isinstance(payload.get("result"), list):
                    raise RuntimeError("Telegram returned an invalid updates response")
                for update in payload["result"]:
                    try:
                        await process_telegram_update(update)
                    except asyncio.CancelledError:
                        raise
                    except Exception as exc:
                        detail = getattr(exc, "key", "")
                        log.error("Telegram update failed (%s%s); it will be retried",
                                  type(exc).__name__, f": {detail}" if detail else "")
                        await asyncio.sleep(3)
                        break
                    update_id = update.get("update_id")
                    if type(update_id) is not int:
                        raise RuntimeError("Telegram update has no integer update_id")
                    offset = max(offset or 0, update_id + 1)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log.error("Telegram polling failed (%s); retrying shortly", type(exc).__name__)
                await asyncio.sleep(5)


PAIRED = "আপনার জমি সাথীর সঙ্গে যুক্ত হয়েছে। নিজের ভাষায় কথা বা কণ্ঠ পাঠান।"
PAIR_HELP = "আগে ফসল সাথী অ্যাপে Telegram যুক্ত করুন। সেখানে পাওয়া কোড দিয়ে /start পাঠান।"
RECAP_WORDS = {"/recap", "🌤 আজকের খবর", "আজকের খবর", "🌤 Today", "today"}
DEFAULT_LAT, DEFAULT_LON = 22.5726, 88.3639


def _farm_center(uid):
    boundary = next(iter(farms.geometry(uid).values()), None)
    if boundary:
        return boundary["centerLat"], boundary["centerLon"]
    return DEFAULT_LAT, DEFAULT_LON


def _looks_like_question(text):
    trimmed = text.strip()
    if trimmed.endswith(("?", "？")):
        return True
    lowered = trimmed.casefold()
    markers = ("কী", "কি ", "কেন", "কিভাবে", "কীভাবে", "কত ", "কবে", "কোথায়",
               "what", "how", "why", "when", "where", "which", "can i", "should i")
    return any(marker in lowered for marker in markers)


def plots_reply(uid):
    """Every owned plot with its records and advice, in the farmer's language."""
    language = farms.profile(uid)["language"]
    publish = calls.for_user(uid)
    with accounts.lock(uid):
        account = accounts.get(uid)
    state = inspect(account, publish)
    fields = state["fields"]
    if not fields:
        return ("প্রথমে অ্যাপে একটি জমি যোগ করুন।" if language == "bn"
                else "Add a plot in the app first.")
    cards = farms.soil(uid)
    scans = farms.scans(uid)
    tasks = farms.tasks(uid)
    boundaries = farms.geometry(uid)
    lines = ["আপনার জমি:" if language == "bn" else "Your plots:"]
    for number, field in enumerate(fields, 1):
        slot = field["slot"]
        card = cards.get(slot)
        latest = next((scan for scan in scans if scan["slot"] == slot), None)
        open_tasks = [task for task in tasks if task["slot"] == slot]
        area = (boundaries.get(slot) or {}).get("areaHa")
        parts = [f"{number}. {field['name']} · {field['crop']} · {field['season']} · {field['stage']}"]
        if language == "bn":
            if area: parts.append(f"সীমানা {area} ha")
            if card and card.get("ph"): parts.append(f"মাটি pH {card['ph']}")
            if latest: parts.append(f"শেষ স্ক্যান: {latest['topLabel']} ({round(latest['topConfidence'] * 100)}%)")
            if open_tasks: parts.append(f"বাকি কাজ: {open_tasks[0]['title']}")
        else:
            if area: parts.append(f"boundary {area} ha")
            if card and card.get("ph"): parts.append(f"soil pH {card['ph']}")
            if latest: parts.append(f"last scan: {latest['topLabel']} ({round(latest['topConfidence'] * 100)}%)")
            if open_tasks: parts.append(f"open task: {open_tasks[0]['title']}")
        lines.append(" · ".join(parts))
    lines.append(("এখনকার কাজ: " if language == "bn" else "Next step: ") + describe(state, language))
    lines.append("একটি জমির কথা বা পাতার ছবি পাঠাতে পারেন।" if language == "bn"
                 else "Send a note or a leaf photo for any plot.")
    return "\n".join(lines)


def _store_scan(uid, slot, image, result, note, crop_match):
    folder = farms.photo_root / uid / "scans"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    scan_id = uuid.uuid4().hex
    temporary = folder / f"{scan_id}.part"
    target = folder / f"{scan_id}.jpg"
    try:
        buffer = BytesIO()
        image.save(buffer, format="JPEG", quality=82, optimize=True)
        temporary.write_bytes(buffer.getvalue())
        saved = farms.save_scan(uid, slot, object_key=target.name, result=result,
                                note=note, crop_match=crop_match)
        temporary.replace(target)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
    return saved


def _telegram_scan(uid, data):
    language = farms.profile(uid)["language"]
    image = prepare_scan(data)
    result = screen_leaf(image)
    publish = calls.for_user(uid)
    with accounts.lock(uid):
        account = accounts.get(uid)
    state = inspect(account, publish, cue="Recall my current plots and crops")
    if not state["fields"]:
        return ("আগে অ্যাপে একটি জমি যোগ করুন।" if language == "bn" else "Add a plot in the app first."), language, uid
    slot = account.active if account.active < len(state["fields"]) else 0
    field = state["fields"][slot]
    top = result["predictions"][0]
    advice = scan_advice(top, field["crop"], language)
    _store_scan(uid, slot, image, result, "sent via Telegram", advice["cropMatch"])
    percentage = round(top["confidence"] * 100)
    if language == "bn":
        text = (f"পাতার ছবি · {field['name']} ({field['crop']}): {top['label']} · {percentage}%\n"
                f"{advice['advice']}\n{advice['disclaimer']}")
    else:
        text = (f"Leaf photo · {field['name']} ({field['crop']}): {top['label']} · {percentage}%\n"
                f"{advice['advice']}\n{advice['disclaimer']}")
    if not advice["cropMatch"] and advice["note"]:
        text += "\n" + advice["note"]
    return text, language, uid


async def _telegram_photo(message, sender, token):
    uid = accounts.telegram_owner(sender)
    if not uid:
        return PAIR_HELP, "bn", None
    photos = [item for item in message.get("photo") or []
              if isinstance(item, dict) and item.get("file_id")]
    if not photos:
        raise Problem("invalid")
    best = max(photos, key=lambda item: item.get("file_size", 0))
    async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
        info = await client.get(f"https://api.telegram.org/bot{token}/getFile",
                                params={"file_id": best["file_id"]})
        info.raise_for_status()
        payload = info.json()
        if not payload.get("ok"):
            raise RuntimeError("Telegram could not provide the photo")
        file_path = payload["result"]["file_path"]
        image = await client.get(f"https://api.telegram.org/file/bot{token}/{file_path}")
        image.raise_for_status()
        data = image.content
    if len(data) > MAX_PHOTO_BYTES:
        raise Problem("photo_size", 413)
    return await asyncio.to_thread(_telegram_scan, uid, data)


async def run_agent(uid, question, language, *, plan_slot=None, revision=None, selection=None):
    """Answer one question with the agent tools over this farmer's own records."""
    if not isinstance(question, str) or not question.strip() or len(question) > 1200 or language not in ("en", "bn"):
        raise Problem("question")
    publish = calls.for_user(uid)
    account = accounts.get(uid)

    def build_tools():
        def recall_memory(query):
            found = recall(uid, str(query)[:400], context=True, publish=publish)
            return {"briefing": found.briefing[:900], "context": found.context}

        def list_fields():
            state = inspect(account, publish, cue="Recall my current plots and crops")
            return {"fields": state["fields"], "step": state["step"]}

        def get_soil(slot):
            card = farms.soil(uid, int(slot))
            return {"card": card, "reading": soil_interpret(soil_validate({
                k: v for k, v in card.items()
                if k in {"soilType", "ph", "organicMatter", "moisture", "drainage"}
            })) if card else None}

        def get_scans(slot):
            rows = farms.scans(uid, slot=int(slot))
            return {"scans": [{
                "label": row["topLabel"], "confidence": row["topConfidence"],
                "healthy": bool(row["isHealthy"] and row["cropMatch"]), "matches_crop": bool(row["cropMatch"]),
                "created_at": row["createdAt"],
            } for row in rows[:5]]}

        def get_inventory():
            return {"items": farms.inventory(uid)}

        def get_tasks():
            active = context["active_plot"]
            slot = active["slot"] if active else None
            return {"tasks": [row for row in farms.tasks(uid) if row["slot"] in (None, slot)]}

        def save_task(title, detail="", due="", slot=None):
            if slot is None and context["active_plot"]:
                slot = context["active_plot"]["slot"]
            with accounts.lock(uid):
                current = accounts.get(uid)
                if slot is not None:
                    owned_slot(current, slot)
                return farms.save_task(uid, str(title)[:200], str(detail)[:500], str(due)[:40], slot)

        def get_plot_records(slot):
            with accounts.lock(uid):
                owned_slot(accounts.get(uid), slot)
                return summary(farms, uid, {"slot": slot})

        return {
            "recall_memory": recall_memory, "list_fields": list_fields,
            "get_soil": get_soil, "get_scans": get_scans,
            "get_inventory": get_inventory, "get_tasks": get_tasks,
            "get_plot_records": get_plot_records,
            "refresh_briefing": lambda: recall(uid, question, publish=publish).briefing,
            "save_task": save_task,
        }

    def prepare_context():
        with accounts.lock(uid):
            current = accounts.get(uid)
            focus = focused_slot(current)
            if selection is not None:
                point = farms.geometry(uid).get(focus)
                if (type(selection.get("slot")) is not int or selection["slot"] != focus
                        or type(selection.get("version")) is not int or selection["version"] != current.version
                        or selection.get("revision") != (point and point["updatedAt"])):
                    raise Problem("stale", 409)
            state = inspect(current, publish, cue=question, include_briefing=True)
            active = state["field"]
            if plan_slot is not None:
                owned_slot(current, plan_slot)
                point = farms.geometry(uid).get(plan_slot)
                if not point or point["updatedAt"] != revision:
                    raise Problem("map_changed", 409)
                active = next(f for f in state["fields"] if f["slot"] == plan_slot)
            else:
                active = named_plot(question, state["fields"], active)
                plot = active["name"] if active else "the farmer's farm"
                note = sentence(current.day.isoformat(), question, plot)
                remember(uid, note, record="question-" + uuid.uuid5(uuid.NAMESPACE_URL, note).hex, publish=publish)
        return {
            "gemini_allowed": bool(farms.profile(uid)["gemini_allowed"]),
            "active_plot": active, "soil": farms.soil(uid, active["slot"]) if active else None,
            "plots": state["fields"], "current_step": state["step"] if state["field"] == active else None,
            "recent_notes": [{"date": e["date"], "words": e["words"]} for e in state["events"]
                             if active and e["slot"] == active["slot"]][-8:],
            "briefing": state.get("briefing", "")[:900],
        }

    context = await asyncio.to_thread(prepare_context)
    tools = build_tools()
    if plan_slot is not None:
        if not context["gemini_allowed"]:
            raise Problem("gemini_consent", 403)
        # Automated prompts describe only this field. Never record them as farmer statements.
        context["plots"] = [context["active_plot"]]
        context.pop("recent_notes", None)
    await enriched_context(farms, uid, question, context, revision=revision if plan_slot is not None else None)
    exact = local_answer(question, language, context)
    if exact:
        return {**exact, "slot": context["active_plot"]["slot"]}
    if plan_slot is not None:
        tools = {key: tools[key] for key in ("refresh_briefing", "recall_memory")}
    answer = await agent_answer(question, language, context, tools)
    if plan_slot is not None:
        if farms.geometry(uid).get(plan_slot, {}).get("updatedAt") != revision:
            raise Problem("map_changed", 409)
    if context["active_plot"]:
        answer["slot"] = context["active_plot"]["slot"]
    return answer


def _agent_reply(answer, language):
    parts = [answer["reply"]]
    if answer.get("action"):
        parts.append(("পরের কাজ: " if language == "bn" else "Next step: ") + answer["action"])
    if answer.get("when"):
        parts.append(("কখন: " if language == "bn" else "When: ") + answer["when"])
    return "\n".join(parts)


async def recap_reply(uid):
    """Daily recap in the xFarm Agent style: live weather, next step, open task."""
    language = farms.profile(uid)["language"]
    publish = calls.for_user(uid)
    with accounts.lock(uid):
        account = accounts.get(uid)
    state = await asyncio.to_thread(inspect, account, publish)
    try:
        point = farms.geometry(uid).get(account.active)
        if not point:
            raise Problem("map_required")
        cast = await weather_forecast(point["centerLat"], point["centerLon"])
        label = cast["label"]["bn" if language == "bn" else "en"]
        if language == "bn":
            weather_line = (f"আজ {label}। এখন {cast['temperature']}°C, আর্দ্রতা {cast['humidity']}%, "
                            f"বৃষ্টি {cast['precipitation']} মিমি, বাতাস {cast['wind']} কিমি/ঘণ্টা।")
        else:
            weather_line = (f"Today: {label}. Now {cast['temperature']}°C, humidity "
                            f"{cast['humidity']}%, rain {cast['precipitation']} mm, wind {cast['wind']} km/h.")
    except Problem:
        weather_line = ("আবহাওয়ার তথ্য এখন পাওয়া যাচ্ছে না।" if language == "bn"
                        else "Weather data is unavailable right now.")
    tasks = farms.tasks(uid)
    step = describe(state, language)
    if language == "bn":
        lines = ["🌤 আজকের খবর", weather_line, f"পরের কাজ: {step}"]
        if tasks:
            lines.append(f"বাকি কাজ: {tasks[0]['title']}")
        lines.append("বিস্তারিত অ্যাপে দেখুন।")
    else:
        lines = ["🌤 Today's recap", weather_line, f"Next step: {step}"]
        if tasks:
            lines.append(f"Open task: {tasks[0]['title']}")
        lines.append("Open the app for details.")
    return "\n".join(lines)


def _telegram_turn(update_id, sender, text):
    """Apply a private message once, marking any committed turn ready for delivery."""
    parts = text.strip().split(maxsplit=1)
    if not parts:
        raise Problem("unclear")
    command = parts[0].split("@", 1)[0]
    if command == "/start" or (text.isdecimal() and len(text) == 12):
        if command == "/start" and len(parts) == 1:
            owner = accounts.telegram_owner(sender)
            if owner:
                language = farms.profile(owner)["language"]
                return ("ফসল সাথী এজেন্ট প্রস্তুত। জমির কথা বলুন, প্রশ্ন করুন বা মেনু থেকে বেছে নিন।"
                        if language == "bn" else
                        "Foshole Sathi Agent ready. Send a field note, ask a question, or use the menu."), language, owner
            return PAIR_HELP, "bn", None
        code = parts[-1].strip()
        uid = accounts.redeem(code, pairing=(update_id, sender))
        accounts.set_telegram_mode(sender, "language")
        return ("Welcome! Choose your language: English or বাংলা.", "en", uid)

    uid = accounts.telegram_owner(sender)
    if not uid:
        return PAIR_HELP, "bn", None
    with accounts.lock(uid):
        account = accounts.get(uid)
        if accounts.telegram_owner(sender) != uid:
            raise Problem("signed_out", 401)
        language = farms.profile(uid)["language"]
        if not account.index:
            return "আগে অ্যাপে আপনার জমির নাম, ফসল আর গাছের অবস্থা যোগ করুন।", "bn", uid

        payload = {"version": account.version, "words": text}
        mode = accounts.telegram_mode(sender)
        step = saved_step(account)
        if mode == "language":
            choice = text.strip().casefold()
            if choice in {"english", "en", "eng"}:
                farms.change_language(uid, "en")
                accounts.set_telegram_mode(sender, "")
                return ("Language set to English. Send a field note, ask a question, or use the menu.",
                        "en", uid)
            if choice in {"বাংলা", "bangla", "bengali", "bn"}:
                farms.change_language(uid, "bn")
                accounts.set_telegram_mode(sender, "")
                return ("ভাষা বাংলা হয়েছে। জমির কথা বলুন, প্রশ্ন করুন বা মেনু ব্যবহার করুন।", "bn", uid)
            return ("Please choose: English or বাংলা.", "en", uid)
        if text in ("❓ Help", "/help"):
            return COMMANDS, language, uid
        if text in ("🌪 ঝড়ের সতর্কতা", "🌪 Cyclone warning"):
            op = "warning"
        elif account.storm == "warning":
            if text.strip(" ।.!").casefold() not in {"ঝড় কেটেছে", "ঝড় কেটেছে", "ঝড় কেটে গেছে",
                                                      "ঝড় কেটে গেছে", "official all clear", "official all-clear"}:
                return "বাইরে যাবেন না। সরকারি সতর্কতা উঠে গেলে বলুন, ঝড় কেটে গেছে।", "bn", uid
            op = "clear"
        elif account.storm == "hit":
            state = inspect(account, calls.for_user(uid), cue=text)
            matches = [item for item in state["fields"] if item["name"] in text]
            if len(matches) != 1:
                return "একটি জমির নাম আর তার ক্ষতির কথা একসঙ্গে বলুন।", "bn", uid
            payload["slot"] = matches[0]["slot"]
            no_damage = any(term in text.casefold() for term in ("ক্ষতি হয়নি", "ক্ষতি নেই", "no damage"))
            op = "undamaged" if no_damage else "damage"
        elif step == "due":
            op = "outcome"
        elif text in ("📦 মজুত বলুন", "📦 মজুত", "📦 Stores", "/stock"):
            accounts.set_telegram_mode(sender, "inventory")
            return ("আপনার কাছে কী কী আছে, নাম আর পরিমাণ নিজের ভাষায় বলুন বা লিখুন।" if language == "bn"
                    else "Tell me what you have, with the names and amounts you use."), language, uid
        elif text in ("📔 জমির কথা", "📔 Field note", "/report"):
            accounts.set_telegram_mode(sender, "report")
            return ("আপনার জমিতে কী হয়েছে, নিজের ভাষায় বলুন বা কণ্ঠ পাঠান।" if language == "bn"
                    else "Tell me what happened on your plot, by text or voice."), language, uid
        elif text in ("🤖 এজেন্ট", "🤖 Agent", "/agent"):
            accounts.set_telegram_mode(sender, "agent")
            return ("কী জানতে চান লিখুন বা বলুন। জমি, মজুত, মাটি বা পরামর্শ নিয়ে প্রশ্ন করতে পারেন।" if language == "bn"
                    else "Ask me anything about your farm, stores, soil or advice."), language, uid
        elif text in ("🌱 জমির তালিকা", "🌱 My plots", "/plots", "my plots"):
            return plots_reply(uid), language, uid
        elif text in ("🗣 ভাষা", "🗣 Language", "/lang"):
            accounts.set_telegram_mode(sender, "language")
            return ("Choose your language: English or বাংলা.", "en", uid)
        elif text.startswith("/lang "):
            code = text.split(maxsplit=1)[1].strip().casefold()
            if code not in {"bn", "en"}:
                return "ছোট ভাষা-কোড দিন: /lang bn বা /lang en", language, uid
            farms.change_language(uid, code)
            return ("ভাষা বাংলা হয়েছে।" if code == "bn" else "Language set to English."), code, uid
        elif mode in {"inventory", "report"}:
            op = mode
        elif step == "spots" and done(text):
            op = "done"
        else:
            op = "report"
        payload["op"] = op
        if op in {"done", "clear"}:
            payload["confirmed"] = True
        result = turn(account, payload, calls.for_user(uid))
        accounts.save(account, delivery=(update_id, sender, op))
        return describe(result, language), language, uid


def _telegram_redelivery(update_id, sender):
    """Read a committed turn again after a delivery error, without adding a second report."""
    delivery = accounts.telegram_delivery(update_id, sender)
    if not delivery:
        return None
    uid, op, version = delivery
    with accounts.lock(uid):
        if accounts.telegram_owner(sender) != uid:
            return None
        if op == "paired":
            return PAIRED, "bn", uid
        account = accounts.get(uid)
        language = farms.profile(uid)["language"]
        if account.version != version:
            text = ("Your update was saved. Check the app for your latest step." if language == "en"
                    else "আপনার খবর রেখেছি। এখনকার কাজটি অ্যাপে শুনুন।")
            return text, language, uid
        state = inspect(account, calls.for_user(uid))
        if op in {"damage", "undamaged"} and state["step"] != "due":
            state["step"] = op
        return describe(state, language), language, uid


def _private_sender(message):
    if not isinstance(message, dict):
        return None
    chat, author = message.get("chat") or {}, message.get("from") or {}
    if not isinstance(chat, dict) or not isinstance(author, dict):
        return None
    sender = author.get("id")
    if (type(sender) is not int or sender <= 0 or chat.get("type") != "private"
            or chat.get("id") != sender or author.get("is_bot")):
        return None
    return str(sender)


async def _telegram_prepare(message, update_id, sender, token):
    if message.get("voice") and not accounts.telegram_owner(sender):
        return PAIR_HELP, "bn", None
    try:
        if message.get("photo"):
            return await _telegram_photo(message, sender, token)
        text = await telegram_voice_text(message, token)
        uid = accounts.telegram_owner(sender)
        stripped = text.strip()
        if uid:
            language = farms.profile(uid)["language"]
            mode = accounts.telegram_mode(sender)
            if mode == "language":
                return await asyncio.to_thread(_telegram_turn, update_id, sender, text)
            if stripped in RECAP_WORDS or stripped.startswith("/recap"):
                return await recap_reply(uid), language, uid
            queries = {
                "/fuel": "How much fuel will I need?", "/markets": "Which markets are nearby?",
                "/demand": "What market demand is recorded?", "/soil": "What soil is on my plot?",
                "/grow": "What vegetables or fruit could I grow here?", "/weather": "What is the weather?",
            }
            if stripped in queries:
                return _agent_reply(await run_agent(uid, queries[stripped], language), language), language, uid
            if stripped.startswith("/ask") or mode == "agent" or (
                    (_looks_like_question(stripped) or small_talk(stripped))
                    and not accounts.get(uid).storm):
                if mode == "agent":
                    accounts.set_telegram_mode(sender, "")
                question = stripped.removeprefix("/ask").strip()
                if question:
                    answer = await run_agent(uid, question, language)
                    return _agent_reply(answer, language), language, uid
        return await asyncio.to_thread(_telegram_turn, update_id, sender, text)
    except Problem as exc:
        if exc.status >= 500:
            raise
        # An expired pairing code or invalid reply must not poison the whole polling queue.
        if exc.key in {"bad_code", "slow"}:
            return "কোডটি ব্যবহার করা যায়নি। অ্যাপ থেকে নতুন কোড নিন।", "bn", None
        return "বুঝতে পারিনি। বর্তমান কাজটি অ্যাপে দেখে আবার বলুন।", "bn", None


async def process_telegram_update(update):
    update_id = update.get("update_id") if isinstance(update, dict) else None
    if type(update_id) is not int:
        raise Problem("invalid")
    message = update.get("message")
    sender = _private_sender(message)
    if not sender or not (message.get("voice") or message.get("photo")
                          or isinstance(message.get("text"), str)):
        return {"ok": True, "ignored": True}
    token = bot_token()
    status = accounts.claim_telegram_update(update_id)
    if status == "duplicate":
        return {"ok": True, "duplicate": True}
    if status == "busy":
        raise Problem("telegram_processing", 503)
    try:
        if status == "deliver":
            delivery = await asyncio.to_thread(_telegram_redelivery, update_id, sender)
        else:
            delivery = await _telegram_prepare(message, update_id, sender, token)
        if delivery:
            reply, language, uid = delivery
            if not uid or accounts.telegram_owner(sender) == uid:
                await telegram_reply(int(sender), reply, language)
        accounts.finish_telegram_update(update_id)
        return {"ok": True}
    except (Exception, asyncio.CancelledError) as exc:
        accounts.release_telegram_update(update_id)
        if isinstance(exc, httpx.HTTPError):
            # Telegram URLs contain the token. Never expose them in exception traces.
            log.error("Telegram HTTP call failed (%s)", type(exc).__name__)
            raise Problem("telegram_http", 502) from None
        raise


@app.post("/api/telegram/webhook")
async def telegram_webhook(request: Request):
    token = bot_token()
    secret = os.getenv("TELEGRAM_WEBHOOK_SECRET", "").strip()
    if not secret:
        raise Problem("telegram_unconfigured", 503)
    supplied = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
    if not hmac.compare_digest(supplied, secret):
        raise Problem("telegram_auth", 403)
    return await process_telegram_update(await request.json())


@app.post("/api/speak")
async def speak(request: Request):
    account_from(request)
    payload = await request.json()
    text = payload.get("text") if isinstance(payload, dict) else None
    language = payload.get("language", "bn") if isinstance(payload, dict) else "bn"
    if not isinstance(text, str) or not text.strip() or len(text) > 1600:
        raise Problem("words")
    if language not in {"bn", "en"}:
        raise Problem("language")

    async def audio():
        voice = edge_tts.Communicate(text, speech_voice(text, language), rate="-10%")
        async for chunk in voice.stream():
            if chunk["type"] == "audio":
                yield chunk["data"]

    return StreamingResponse(audio(), media_type="audio/mpeg",
                             headers={"Cache-Control": "no-store"})


# --- Field geometry, soil, screening and the grounded agent ------------------

@app.get("/api/geo")
def get_geometry(request: Request):
    with _farm_account(request) as account:
        return {"fields": farms.geometry(account.uid)}


def _plot_note(account, slot, kind, words, *, append=False):
    """Only save the boundary or observations the farmer submitted, never a forecast."""
    publish = calls.for_user(account.uid)
    state = inspect(account, publish, cue=f"Recall my plot {slot + 1} for {kind}")
    field = next((f for f in state["fields"] if f["slot"] == slot), None)
    if field is None:
        raise Problem("field")
    note = sentence(account.day.isoformat(), words, field["name"])
    key = f"{kind}-{slot}"
    if append:
        remember(account.uid, note, record=key + "-" + uuid.uuid4().hex, publish=publish)
        return
    previous = farms.memory_source(account.uid, key)
    record = key + "-" + uuid.uuid5(uuid.NAMESPACE_URL, note).hex
    if previous and previous["record"] == record:
        return
    saved = remember(account.uid, note, record=record, previous=previous, publish=publish)
    farms.save_memory_source(account.uid, key, saved)


@app.put("/api/geo/{slot}")
def put_geometry(slot: int, request: Request, payload: dict):
    if set(payload) != {"geometry"}:
        raise Problem("geometry")
    geometry = payload["geometry"]
    with _farm_account(request) as account:
        farms.check_boundary(account.uid, slot, request.headers.get("X-Sathi-Boundary"))
        points = farms._geometry(geometry)
        _plot_note(account, slot, "map", "My plot boundary (latitude, longitude) is " +
                   json.dumps(points, separators=(",", ":")))
        return farms.save_geometry(account.uid, slot, points)


@app.delete("/api/geo/{slot}")
def delete_geometry(slot: int, request: Request):
    with _farm_account(request) as account:
        farms.check_boundary(account.uid, slot, request.headers.get("X-Sathi-Boundary"))
        if slot in farms.geometry(account.uid):
            _plot_note(account, slot, "map", "I removed this plot boundary.")
        farms.delete_geometry(account.uid, slot)
    return {"deleted": True}


@app.get("/api/soil")
def get_soil(request: Request):
    with _farm_account(request) as account:
        cards = farms.soil(account.uid)
        for card in cards.values():
            card["reading"] = soil_interpret(soil_validate({
                k: v for k, v in card.items()
                if k in {"soilType", "ph", "organicMatter", "moisture", "drainage"}
            }))
        return {"cards": cards}


@app.put("/api/soil/{slot}")
def put_soil(slot: int, request: Request, payload: dict):
    card = soil_validate(payload)
    with _farm_account(request) as account:
        observations = {k: v for k, v in card.items() if v not in ("", None, 0.0, "unknown", "other")}
        if not observations:
            raise Problem("soil")
        words = json.dumps(observations, ensure_ascii=False)
        _plot_note(account, slot, "soil", "My soil observations: " + words)
        saved = farms.save_soil(account.uid, slot, card)
    return {"card": saved, "reading": soil_interpret(card)}


@app.get("/api/scans")
def get_scans(request: Request, slot: int | None = None):
    with _farm_account(request) as account:
        rows = farms.scans(account.uid, slot=slot)
        language = farms.profile(account.uid)["language"]
        for row in rows:
            row["prediction"] = json.loads(row["prediction"])
            top = row["prediction"]["predictions"][0]
            row["advice"] = scan_advice(top, (top.get("crop") or "") if row["cropMatch"] else "", language)
            row["url"] = f"/api/scans/{row['id']}/image"
        return {"scans": rows}


@app.post("/api/scans")
def add_scan(
    request: Request,
    file: UploadFile = File(...),
    slot: int = Form(...),
    note: str = Form(""),
):
    account = account_from(request)
    content_length = request.headers.get("content-length")
    if content_length and int(content_length) > MAX_PHOTO_BYTES + 256_000:
        raise Problem("photo_size", 413)
    data = file.file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise Problem("photo_size", 413)
    image = prepare_scan(data)
    result = screen_leaf(image)
    with _farm_account(request) as current:
        if account.uid != current.uid or account.version != current.version:
            raise Problem("stale", 409)
        publish = calls.for_user(current.uid)
        state = inspect(current, publish, cue="Recall my current plots and crops")
        field = next((item for item in state["fields"] if item["slot"] == slot), None)
        if field is None:
            raise Problem("field")
        crop = field["crop"]
        top = result["predictions"][0]
        interpretation = scan_advice(top, crop, farms.profile(current.uid)["language"])
        saved = _store_scan(current.uid, slot, image, result, note,
                            interpretation["cropMatch"])
    return {
        **{key: value for key, value in saved.items() if key != "prediction"},
        "prediction": result, "advice": interpretation,
        "url": f"/api/scans/{saved['id']}/image",
    }


@app.get("/api/scans/{scan_id}/image")
def scan_image(scan_id: str, request: Request):
    with _farm_account(request) as account:
        record = farms.scan(account.uid, scan_id)
        path = (farms.photo_root / account.uid / "scans" / record["objectKey"]).resolve()
        allowed = (farms.photo_root / account.uid / "scans").resolve()
        require_path = path.parent == allowed and path.is_file()
        if not require_path:
            raise Problem("scan_not_found", 404)
        return Response(path.read_bytes(), media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/tasks")
def get_tasks(request: Request):
    with _farm_account(request) as account:
        return {"tasks": farms.tasks(account.uid)}


@app.post("/api/tasks")
def post_task(request: Request, payload: dict):
    with _farm_account(request) as account:
        if payload.get("slot") is not None:
            owned_slot(account, payload["slot"])
        return farms.save_task(
            account.uid, payload.get("title", ""), payload.get("detail", ""),
            payload.get("due", ""), payload.get("slot"), source="farmer",
        )


@app.post("/api/tasks/{task_id}/done")
def done_task(task_id: str, request: Request):
    with _farm_account(request) as account:
        farms.finish_task(account.uid, task_id)
    return {"done": True}


@app.get("/api/kb/search")
def search_knowledge(request: Request, q: str = ""):
    account_from(request)
    return {"notes": retrieve_knowledge(q, limit=5)}


@app.post("/api/agent")
async def agent(request: Request, payload: dict):
    question = payload.get("question") if isinstance(payload, dict) else None
    language = payload.get("language", "bn") if isinstance(payload, dict) else "bn"
    uid = account_from(request).uid
    if isinstance(payload, dict) and payload.get("purpose") == "plot_plan":
        if type(payload.get("slot")) is not int:
            raise Problem("field")
        cue = ("What should I grow next on the selected plot? Give one cautious, timed step for this crop "
               "or a small next-season trial using the soil, weather and West Bengal market reports. "
               "If unsuitable or uncertain, explain the main constraint. No orders are implied by prices.")
        return await run_agent(uid, cue, language, plan_slot=payload["slot"], revision=payload.get("revision"))
    selection = payload.get("selection") if isinstance(payload, dict) else None
    if selection is not None and not isinstance(selection, dict):
        raise Problem("field")
    return await run_agent(uid, question, language, selection=selection)


def _plot_input(request, slot):
    with _farm_account(request) as account:
        slot = owned_slot(account, slot)
        return account.uid, farms.geometry(account.uid).get(slot)


@app.get("/api/fuel")
def get_fuel(request: Request, slot: int):
    uid, point = _plot_input(request, slot)
    return {"plan": saved_plan(farms, uid, slot, point)}


@app.post("/api/fuel")
def post_fuel(request: Request, payload: dict):
    with _farm_account(request) as account:
        slot = owned_slot(account, payload.get("slot"))
        point = farms.geometry(account.uid).get(slot)
        result = plan(payload, point and point["areaHa"])
        if payload.get("save") is True:
            data = {"inputs": result["inputs"]}
            rows = farms.plot_records(account.uid, slot, "fuel")
            if not rows or rows[0]["inputs"] != result["inputs"]:
                _plot_note(account, slot, "fuel", result["statement"], append=True)
                farms.record_plot(account.uid, slot, "fuel", data)
        return result


@app.get("/api/markets")
async def get_markets(request: Request, slot: int, prices: bool = False, commodity: str = ""):
    from src.server.markets import nearby
    if prices:
        if commodity and commodity not in CROPS:
            raise Problem("commodity")
        field, point, _ = await asyncio.to_thread(_grow_inputs, request, slot)
        if not point:
            raise Problem("map_required", 409)
        return await trade(point, field["crop"], commodity)
    uid, point = await asyncio.to_thread(_plot_input, request, slot)
    result = await nearby(point["centerLat"], point["centerLon"]) if point else {"markets": []}
    return {**result, "reports": farms.plot_records(uid, slot, "market")}


@app.post("/api/markets")
def post_market(request: Request, payload: dict):
    from src.server.markets import validate
    with _farm_account(request) as account:
        slot = owned_slot(account, payload.get("slot"))
        report = validate(payload)
        _plot_note(account, slot, "market", report["statement"], append=True)
        return farms.record_plot(account.uid, slot, "market", report)


def _grow_inputs(request, slot):
    with _farm_account(request) as account:
        slot = owned_slot(account, slot)
        state = inspect(account, calls.for_user(account.uid), cue="Recall my soil, crop and stage for this plot.")
        field = next(f for f in state["fields"] if f["slot"] == slot)
        return field, farms.geometry(account.uid).get(slot), farms.soil(account.uid, slot)


@app.get("/api/growing")
async def get_growing(request: Request, slot: int, overview: bool = False):
    field, point, card = await asyncio.to_thread(_grow_inputs, request, slot)
    if not overview:
        return await growing_info(field, point, card, await conditions(point))
    if not point:
        raise Problem("map_required", 409)
    from src.server.markets import nearby
    uid = account_from(request).uid
    weather, soil, market, places = await asyncio.gather(
        conditions(point), growing_info(field, point, card, None), trade(point, field["crop"]),
        nearby(point["centerLat"], point["centerLon"]))
    if weather:
        from src.server.growing import _plan
        soil.update(_plan(field, card or {}, weather, soil.get("estimate")))
    if farms.geometry(uid).get(slot) != point:
        raise Problem("map_changed", 409)
    if farms.profile(uid)["gemini_allowed"]:
        save_preview(uid, field, point["updatedAt"], card, weather, soil, market, places)
    return {"slot": slot, "revision": point["updatedAt"], "crop": field["crop"], "area": point["areaHa"],
            "weather": weather, "soil": soil, "trade": market, "markets": places["markets"][:3],
            "reports": farms.plot_records(uid, slot, "market")[:3],
            "fuel": saved_plan(farms, uid, slot, point), "gemini": bool(farms.profile(uid)["gemini_allowed"])}


@app.get("/api/weather")
async def weather(request: Request, slot: int | None = None):
    account = account_from(request)
    point = farms.geometry(account.uid).get(focused_slot(account) if slot is None else slot)
    if not point:
        raise Problem("map_required", 409)
    return await weather_forecast(point["centerLat"], point["centerLon"])


@app.get("/health")
def health():
    return {"status": "ok"}


dist = ROOT / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1",
                port=int(os.environ.get("PORT") or "8000"), reload=False)
