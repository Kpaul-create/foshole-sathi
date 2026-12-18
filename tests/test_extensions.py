import json

import pytest

from src.server import agent, disease, soil
from src.server.farm_store import FarmStore


def test_polygon_area_is_in_hectares():
    square = [[22.0, 88.0], [22.0, 88.01], [22.01, 88.01], [22.01, 88.0]]
    area = FarmStore._area_hectares(square)
    assert 80 < area < 120  # ~1 km² = 100 ha at this latitude


def test_soil_advice_only_reports_what_was_given():
    card = soil.validate({
        "soilType": "clay", "ph": 5.0, "drainage": "poor",
        "organicMatter": "low", "moisture": "wet",
    })
    reading = soil.interpret(card)
    texts = " ".join(n["text_en"] for n in reading["notes"])
    assert "acidic" in texts and "drainage" in texts
    assert not any(word in texts.lower() for word in ("dose", "spray", "kg per", "urea"))
    with pytest.raises(Exception):
        soil.validate({"ph": 15})


def test_disease_advice_never_prescribes_and_flags_crop_mismatch():
    top = {"label": "Tomato with Early Blight", "confidence": 0.9,
           "crop": "tomato", "healthy": False}
    result = disease.advice(top, "dhan", "en")
    assert result["verdict"] == "needs_check" and not result["cropMatch"]
    assert "extension worker" in result["advice"]
    assert "never" not in result["disclaimer"].lower() or "spray" in result["disclaimer"].lower()
    assert disease.healthy("Healthy Tomato Plant")
    assert disease.crop_of("Potato with Late Blight") == "potato"


def test_agent_retrieval_uses_verbatim_kb_and_offline_mode(monkeypatch):
    monkeypatch.setattr(agent, "knowledge", lambda: [
        {"q": "How to manage early shoot borer in sugarcane?", "a": "Plant resistant varieties such as CO 312."},
        {"q": "What is the capital of France?", "a": "Paris."},
    ])
    found = agent.retrieve("resistant sugarcane varieties for borer")
    assert found and "CO 312" in found[0]["a"]
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    import asyncio

    result = asyncio.run(agent.answer("borer in sugarcane", "en", {}, {}))
    assert result["offline"] is True and "CO 312" in result["reply"]


def test_banglish_and_bengali_speech_pick_the_right_voice():
    from src.server.language import small_talk, speech_voice

    assert speech_voice("kemon acho", "bn") == "en-IN-NeerjaNeural"
    assert speech_voice("আমার ধানের পাতায় দাগ", "bn") == "bn-IN-TanishaaNeural"
    assert speech_voice("hello", "en") == "en-IN-NeerjaNeural"
    assert small_talk("kemon acho")
    assert not small_talk("পাতায় দাগ দেখেছি")


def test_weather_labels_are_fixed_and_bilingual():
    from src.server import weather

    assert weather.describe(0) == {"en": "Clear sky", "bn": "পরিষ্কার আকাশ"}
    assert weather.describe(95)["bn"] == "বজ্রঝড়"
    assert weather.describe(12345) == {"en": "Weather", "bn": "আবহাওয়া"}


def test_live_weather_rejects_invalid_coordinates():
    import asyncio
    from src.server import weather
    from src.server.accounts import Problem

    with pytest.raises(Problem):
        asyncio.run(weather.forecast(120, 88))


def test_geometry_soil_scan_and_tasks_are_owner_scoped_and_erased(tmp_path):
    store = FarmStore(tmp_path / "farm.sqlite3", tmp_path / "photos")
    owner = "a" * 64
    geo = store.save_geometry(owner, 0, [[22.0, 88.0], [22.0, 88.01], [22.01, 88.01]])
    assert geo["areaHa"] > 0
    assert store.geometry(owner)[0]["centerLat"] == geo["centerLat"]
    card = soil.validate({"soilType": "loam", "ph": 6.8, "drainage": "good"})
    assert store.save_soil(owner, 0, card)["ph"] == 6.8
    saved = store.save_scan(owner, 0, object_key="x.jpg", note="", crop_match=False, result={
        "predictions": [{"label": "Healthy Tomato Plant", "confidence": 0.8,
                         "crop": "tomato", "healthy": True}], "model": "test"})
    assert store.scans(owner)[0]["id"] == saved["id"]
    task = store.save_task(owner, "Show a leaf to the adviser")
    assert store.tasks(owner)[0]["id"] == task["id"]
    store.finish_task(owner, task["id"])
    assert store.tasks(owner) == []
    store.forget(owner)
    assert store.geometry(owner) == {} and store.soil(owner) == {}
    assert store.scans(owner) == [] and store.tasks(owner, only_open=False) == []
