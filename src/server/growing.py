"""A topsoil estimate for the saved plot centre, kept separate from farmer observations."""
from __future__ import annotations

import asyncio
from io import BytesIO
import logging
import time

import httpx
from PIL import Image

from .accounts import require

log = logging.getLogger("farm.growing")
PARTS = ("sand", "silt", "clay")
_CACHE: dict[tuple[float, float], tuple[float, dict | None]] = {}

# ISRIC SoilGrids 2.0 mean, 250 m, surface 0–5 cm, CC BY 4.0.
# https://maps.isric.org/generated/soilgrids/sand.html
# USDA Soil Survey Manual, chapter 3, definitions of texture classes.
TEXTURES = {
    "Sand": "বালিমাটি", "Loamy sand": "দোআঁশযুক্ত বালিমাটি",
    "Sandy loam": "বেলে দোআঁশ", "Loam": "দোআঁশ", "Silt loam": "পলি দোআঁশ",
    "Silt": "পলি", "Sandy clay loam": "বেলে এঁটেল দোআঁশ", "Clay loam": "এঁটেল দোআঁশ",
    "Silty clay loam": "পলি এঁটেল দোআঁশ", "Sandy clay": "বেলে এঁটেল",
    "Silty clay": "পলি এঁটেল", "Clay": "এঁটেল মাটি",
}


def texture_class(sand: float, silt: float, clay: float) -> str:
    """USDA mineral texture triangle, percentages of the fine earth fraction."""
    if silt + 1.5 * clay < 15:
        return "Sand"
    if silt + 2 * clay < 30:
        return "Loamy sand"
    if (clay < 20 and sand > 52) or (clay < 7 and silt < 50):
        return "Sandy loam"
    if clay < 27 and 28 <= silt < 50:
        return "Loam"
    if silt >= 80 and clay < 12:
        return "Silt"
    if silt >= 50 and clay < 27:
        return "Silt loam"
    if sand > 45:
        return "Sandy clay loam" if clay < 35 else "Sandy clay"
    if clay < 40:
        return "Clay loam" if sand > 20 else "Silty clay loam"
    return "Silty clay" if silt >= 40 else "Clay"


def composition(sand, silt, clay):
    """Reject missing/invalid samples. Correct only rounding of the total."""
    values = (sand, silt, clay)
    if not all(type(x) in (int, float) and 0 <= x <= 100 for x in values):
        return None
    total = sum(values)
    if not 99 <= total <= 101:
        return None
    percentages = [x * 100 / total for x in values]
    label = texture_class(*percentages)
    return {**dict(zip(PARTS, (round(x, 1) for x in percentages))),
            "texture": {"en": label, "bn": TEXTURES[label]}}


async def _sample(client, part, bbox):
    # WCS returns the numerical raster, unlike a colour-rendered map tile.
    params = {
        "SERVICE": "WCS", "VERSION": "1.0.0", "REQUEST": "GetCoverage",
        "COVERAGE": f"{part}_0-5cm_mean", "CRS": "EPSG:4326", "BBOX": bbox,
        "WIDTH": 1, "HEIGHT": 1, "FORMAT": "GEOTIFF_INT16",
    }
    response = await client.get(f"https://maps.isric.org/mapserv/{part}", params=params)
    response.raise_for_status()
    with Image.open(BytesIO(response.content), formats=["TIFF"]) as raster:
        if raster.size != (1, 1) or raster.mode != "I":
            raise ValueError("Unexpected coverage format")
        grams_per_kg = raster.getpixel((0, 0))
        if not 0 <= grams_per_kg <= 1000:
            return None
        return grams_per_kg / 10


async def _mapped(lat: float, lon: float):
    # Cache only public map values, never the farmer's profile or a soil card.
    point = (round(lat, 4), round(lon, 4))
    now = time.monotonic()
    if point in _CACHE and _CACHE[point][0] > now:
        return _CACHE[point][1]
    y, x = point
    bbox = f"{x-.001:.4f},{y-.001:.4f},{x+.001:.4f},{y+.001:.4f}"
    try:
        async with asyncio.timeout(9), httpx.AsyncClient(timeout=8, trust_env=False) as client:
            values = await asyncio.gather(*(_sample(client, part, bbox) for part in PARTS))
        estimate = composition(*values)
    except (httpx.HTTPError, ValueError, OSError, Image.DecompressionBombError) as exc:
        log.warning("Topsoil coverage unavailable (%s)", type(exc).__name__)
        estimate = None
    if len(_CACHE) >= 256:
        _CACHE.pop(next(iter(_CACHE)))
    _CACHE[point] = (now + (86400 if estimate else 30), estimate)
    return estimate


def _tip(en, bn):
    return {"en": en, "bn": bn}


def _plan(field, soil, weather, estimate):
    """Use reported texture before mapped texture. Rain is a forecast, never a soil test."""
    fractions = composition(*(soil.get(k) for k in PARTS))
    words = str(field.get("soil") or "").strip()
    soil_type = soil.get("soilType") or soil.get("soil_type")
    reported = str(soil.get("texture") or "").strip()
    if not reported and soil_type and soil_type != "other":
        reported = soil_type
    if not reported and words.casefold() not in {"", "-", "unknown", "other", "জানি না", "অজানা"}:
        reported = words

    if fractions:
        source, texture = "measured", fractions["texture"]["en"]
    elif reported:
        source, texture = "reported", reported
    elif estimate:
        source, texture = "mapped", estimate["texture"]["en"]
    else:
        source, texture = "unknown", ""

    ph = soil.get("ph")
    ph = ph if type(ph) in (int, float) and 0 < ph <= 14 else None
    drainage, moisture = soil.get("drainage"), soil.get("moisture")
    days = (weather or {}).get("days") or []
    rain = days[0].get("rain") if days else None
    rain = rain if type(rain) in (int, float) and 0 <= rain < float("inf") else None
    heavy = texture.casefold() in {
        "clay", "clay loam", "silty clay", "silty clay loam", "sandy clay",
        "কাদামাটি", "এঁটেল", "এঁটেল মাটি", "কাদা মাটি",
    }
    if moisture == "wet" or drainage == "poor" or (rain or 0) > 0:
        step = _tip("When it is safe after rain or watering, check where water collects near roots.",
                    "বৃষ্টি বা সেচের পরে নিরাপদ হলে দেখুন শিকড়ের কাছে কোথায় জল জমে।")
    elif heavy:
        step = _tip("Before planting, check whether the soil stays waterlogged after rain.",
                    "চারা লাগানোর আগে দেখে নিন বৃষ্টির পর জমিতে জল দাঁড়িয়ে থাকে কি না।")
    else:
        step = _tip("Before the next watering, check the soil beneath the surface near the roots.",
                    "পরের বার জল দেওয়ার আগে শিকড়ের কাছে ওপরের মাটির নিচে আর্দ্রতা দেখুন।")

    if heavy or drainage == "poor" or moisture == "wet":
        vegetable = _tip("If the soil is heavy, use a raised nursery bed before sowing tomato seeds to help water drain.",
                         "মাটি ভারী হলে টমেটোর বীজ বোনার আগে উঁচু বীজতলা করুন। এতে জল বেরিয়ে যায়।")
    else:
        vegetable = _tip("After sowing tomato seeds, cover the nursery bed with dry straw to hold moisture until germination.",
                         "টমেটোর বীজ বোনার পরে অঙ্কুর বেরোনো পর্যন্ত শুকনো খড়ে বীজতলা ঢেকে রাখুন। এতে আর্দ্রতা থাকে।")
    fruit = _tip("During a dry spell, mulch the soil under guava trees with dry leaves or straw to conserve moisture.",
                 "শুকনো সময়ে পেয়ারাগাছের নিচের মাটি শুকনো পাতা বা খড় দিয়ে ঢাকুন। এতে আর্দ্রতা থাকে।")
    notes = [f"Plot {field.get('name', '')}, crop {field.get('crop', '')}.",
             f"Soil ({source}): {texture or 'no texture available'}."]
    if source == "mapped":
        notes.append("ISRIC SoilGrids 0–5 cm prediction at 250 m resolution, unverified.")
    if ph:
        notes.append(f"Reported pH {ph}.")
    if drainage in {"poor", "moderate", "good"}:
        notes.append(f"Reported drainage {drainage}.")
    if moisture in {"dry", "moist", "wet"}:
        notes.append(f"Reported moisture {moisture}.")
    if rain is not None:
        notes.append(f"Open-Meteo forecast today {rain} mm.")
    notes.append(step["en"])
    return {
        "source": source, "reported": reported, "measured": fractions, "estimate": estimate,
        "ph": ph, "drainage": drainage, "moisture": moisture, "rain": rain,
        "step": step, "summary": " ".join(notes),
        "examples": [
            {"name": _tip("Guava", "পেয়ারা"), "tip": fruit,
             "url": "https://nhb.gov.in/Horticulture%20Crops/Guava/Guava1.htm"},
            {"name": _tip("Tomato nursery", "টমেটোর বীজতলা"), "tip": vegetable,
             "url": "https://nhb.gov.in/bulletin_files/vegetable/tomato/tom011.pdf"},
        ],
    }


async def guidance(lat, lon, field, soil, weather):
    """Coordinates come from the account's saved boundary. None permits a card-only plan."""
    located = lat is not None or lon is not None
    if located:
        require(type(lat) in (float, int) and -90 <= lat <= 90, "location")
        require(type(lon) in (float, int) and -180 <= lon <= 180, "location")
    estimate = await _mapped(lat, lon) if located else None
    return {**_plan(field, soil or {}, weather, estimate), "located": located}
