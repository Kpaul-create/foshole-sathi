"""Explicit public demo check. Creates and erases a new synthetic account only."""
from datetime import date, timedelta
import math
import httpx
import pytest

import os

SITE = os.getenv("SATHI_SITE", "https://fsathi.pages.dev")
def live_client():
    options = {}
    if token := os.getenv("SATHI_TEST_TOKEN"):
        assert SITE in {"http://127.0.0.1:8776", "https://fsathi-runtime.kpaul-create.workers.dev"}
        options["headers"] = {"X-Deploy":token}
    return httpx.Client(base_url=SITE, timeout=110, trust_env=False, **options)


def request(client, path, method="GET", payload=None):
    response = client.request(method, "/api/" + path, json=payload)
    if response.status_code >= 400:
        pytest.fail(f"{method} {path} failed with HTTP {response.status_code}: {response.text[:120]}")
    if SITE=="http://127.0.0.1:8776":
        for cookie in client.cookies.jar:
            cookie.secure=False
    return response.json()


def test_two_plot_public_demo():
    with live_client() as client:
        assert client.get("/health").json() == {"status": "ok"}
        assert not request(client, "session")["signedIn"]
        ticket = request(client, "consent", "POST", {"answer": "yes", "language": "en"})
        request(client, "onboard", "POST", ticket)
        try:
            request(client, "farm", "PATCH", {"language": "en"})
            day = date.fromisoformat(request(client, "session")["day"])
            crop = {"name": "the pond plot", "soil": "unknown", "crop": "dhan", "season": "aman",
                    "stage": "growing", "stageCode": "growing", "sown": "a month ago",
                    "sownDate": (day - timedelta(days=30)).isoformat()}
            version = request(client, "session")["version"]
            for slot, name in enumerate(["the pond plot", "eastern plot"]):
                data = request(client, "turn", "POST", {"op": "profile", "version": version, "slot": slot,
                                                        "field": {**crop, "name": name}})
                version = data["version"]
                assert len(data["fields"]) == slot + 1
            assert client.get("/api/weather?slot=0").status_code == 409
            points = [[22.43, 88.51], [22.431, 88.51], [22.431, 88.511], [22.43, 88.511]]
            boundary = request(client, "geo/1", "PUT", {"geometry": points})
            assert boundary["areaHa"] > 0 and request(client, "geo")["fields"]["1"]["geometry"] == points
            assert client.put("/api/geo/7", json={"geometry": points}).status_code >= 400
            weather = request(client, "weather?slot=1")
            assert weather["humidity"] is not None and weather["soilMoisture"] is not None
            guidance = request(client, "growing?slot=1")
            print("Mapped soil", (guidance.get("estimate") or {}).get("texture"), flush=True)
            assert guidance["located"] and guidance["examples"]
            request(client, "soil/1", "PUT", {"soilType": "clay", "ph": 6.2, "drainage": "poor"})
            assert request(client, "soil")["cards"]["1"]["reading"]["notes"]
            assert request(client, "growing?slot=1")["source"] == "reported"
            inputs = {"slot": 1, "task": "tilling", "vehicle": "small red tractor", "fuelLitres": 4,
                      "workedHa": 0.5, "pricePerLitre": 95, "passes": 2, "save": False}
            estimate = request(client, "fuel", "POST", inputs)
            assert math.isclose(estimate["totalLitres"], 16 * boundary["areaHa"], abs_tol=0.0001)
            assert request(client, "fuel?slot=1")["plan"] is None
            request(client, "fuel", "POST", {**inputs, "save": True})
            assert request(client, "fuel?slot=1")["plan"]["inputs"]["vehicle"] == inputs["vehicle"]
            assert request(client, "fuel?slot=0")["plan"] is None
            markets = request(client, "markets?slot=1")["markets"]
            assert markets and markets[0]["distanceKm"] <= markets[-1]["distanceKm"]
            report = {"slot": 1, "produce": "lau", "marketId": markets[0]["id"],
                      "demand": "buyer asked for two crates", "stock": "five baskets"}
            assert client.post("/api/markets", json=report).status_code == 422
            saved = request(client, "markets", "POST", {**report, "confirmed": True})
            assert saved["createdAt"] and request(client, "markets?slot=1")["reports"][0]["id"] == saved["id"]
            assert not request(client, "markets?slot=0")["reports"]
            for question, expected in [("How much fuel do I need?", "small red tractor"),
                                       ("What is market demand?", "five baskets"),
                                       ("What is my soil type?", "clay"),
                                       ("How can I grow vegetables?", "tomato")]:
                answer = request(client, "agent", "POST", {"language": "en", "question": question})
                print("Agent", question, answer["reply"][:110], flush=True)
                assert expected in str(answer).lower()
            speech = client.post("/api/speak", json={"language": "bn", "text": "আমার জমির কথা বলুন।"})
            assert speech.status_code == 200 and speech.headers["Content-Type"].startswith("audio/") and len(speech.content) > 1500
            memory = request(client, "memories")
            assert memory["fields"][1]["name"] == "eastern plot"
            calls = request(client, "memory-log")["calls"]
            assert any(c["rid"] and "remember" in c["name"] for c in calls)
            print("Traced Geniffy calls", sum(bool(c["rid"]) for c in calls), flush=True)
        finally:
            assert request(client, "forget", "POST", {})["forgotten"]
            assert not request(client, "session")["signedIn"]
