"""Live weather from Open-Meteo. No API key, no invented numbers."""
from __future__ import annotations

import time

import httpx

from .accounts import Problem, require

URL = "https://api.open-meteo.com/v1/forecast"
_TTL = 600
_CACHE: dict[tuple[float, float], tuple[float, dict]] = {}

# WMO weather codes returned by Open-Meteo.
_CODES = {
    0: ("Clear sky", "পরিষ্কার আকাশ"),
    1: ("Mainly clear", "প্রায় পরিষ্কার"),
    2: ("Partly cloudy", "আংশিক মেঘ"),
    3: ("Overcast", "মেঘাচ্ছন্ন"),
    45: ("Fog", "কুয়াশা"), 48: ("Rime fog", "বরফ-কুয়াশা"),
    51: ("Light drizzle", "হালকা গুঁড়ি"), 53: ("Drizzle", "গুঁড়ি গুঁড়ি বৃষ্টি"), 55: ("Dense drizzle", "ঘন গুঁড়ি"),
    56: ("Freezing drizzle", "জমাট গুঁড়ি"), 57: ("Dense freezing drizzle", "ঘন জমাট গুঁড়ি"),
    61: ("Light rain", "হালকা বৃষ্টি"), 63: ("Rain", "বৃষ্টি"), 65: ("Heavy rain", "ভারী বৃষ্টি"),
    66: ("Freezing rain", "জমাট বৃষ্টি"), 67: ("Heavy freezing rain", "ভারী জমাট বৃষ্টি"),
    71: ("Light snow", "হালকা তুষার"), 73: ("Snow", "তুষার"), 75: ("Heavy snow", "ভারী তুষার"),
    77: ("Snow grains", "তুষারকণা"),
    80: ("Light showers", "হালকা বৃষ্টির দমকা"), 81: ("Showers", "বৃষ্টির দমকা"), 82: ("Violent showers", "তীব্র বৃষ্টির দমকা"),
    85: ("Snow showers", "তুষারের দমকা"), 86: ("Heavy snow showers", "ভারী তুষারের দমকা"),
    95: ("Thunderstorm", "বজ্রঝড়"), 96: ("Thunderstorm with hail", "শিলাবৃষ্টিসহ বজ্রঝড়"),
    99: ("Severe thunderstorm with hail", "শিলাসহ তীব্র বজ্রঝড়"),
}


def describe(code: int) -> dict:
    en, bn = _CODES.get(int(code), ("Weather", "আবহাওয়া"))
    return {"en": en, "bn": bn}


async def forecast(lat: float, lon: float) -> dict:
    """Return the current conditions and a three-day outlook at one point."""
    require(isinstance(lat, (int, float)) and not isinstance(lat, bool) and -90 <= lat <= 90, "location")
    require(isinstance(lon, (int, float)) and not isinstance(lon, bool) and -180 <= lon <= 180, "location")
    key = (round(float(lat), 3), round(float(lon), 3))
    cached = _CACHE.get(key)
    if cached and time.monotonic() - cached[0] < _TTL:
        return cached[1]
    params = {
        "latitude": key[0], "longitude": key[1],
        "current": ("temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,"
                    "soil_temperature_0cm,soil_moisture_0_to_1cm"),
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum",
        "timezone": "Asia/Kolkata", "forecast_days": 3,
    }
    try:
        async with httpx.AsyncClient(timeout=20, trust_env=False) as client:
            response = await client.get(URL, params=params)
        response.raise_for_status()
        payload = response.json()
        current, daily = payload["current"], payload["daily"]
        code = int(current["weather_code"])
        result = {
            "source": "Open-Meteo",
            "location": {"lat": key[0], "lon": key[1]},
            "time": str(current["time"]),
            "temperature": current["temperature_2m"],
            "humidity": current["relative_humidity_2m"],
            "soilTemperature": current.get("soil_temperature_0cm"),  # °C at the surface
            "soilMoisture": current.get("soil_moisture_0_to_1cm"),  # m³/m³ at 0–1 cm
            "precipitation": current["precipitation"],
            "wind": current["wind_speed_10m"],
            "code": code,
            "label": describe(code),
            "days": [
                {"date": day, "code": int(day_code), "label": describe(day_code),
                 "max": high, "min": low, "rain": rain}
                for day, day_code, high, low, rain in zip(
                    daily["time"], daily["weather_code"], daily["temperature_2m_max"],
                    daily["temperature_2m_min"], daily["precipitation_sum"],
                )
            ],
        }
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        raise Problem("weather_unavailable", 502) from exc
    if len(_CACHE) >= 256:
        _CACHE.pop(next(iter(_CACHE)))
    _CACHE[key] = (time.monotonic(), result)
    return result
