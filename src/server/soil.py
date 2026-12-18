"""Conservative soil-card interpretation from farmer-confirmed observations.

There is no credible soil-from-photo model in use here. Every field comes from
the farmer's own typed or spoken report; the rules below only organise that
information into plain-language observations. No dose, product or yield claim.
"""
from __future__ import annotations

from .accounts import Problem, require

SOIL_TYPES = {
    "alluvial", "black", "clay", "loam", "red", "sandy", "silty", "peat", "other",
}
DRAINAGE = {"poor", "moderate", "good", "unknown"}
ORGANIC = {"low", "medium", "high", "unknown"}
MOISTURE = {"dry", "moist", "wet", "unknown"}


def _note(level: str, en: str, bn: str) -> dict:
    return {"level": level, "text_en": en, "text_bn": bn}


def validate(payload: dict) -> dict:
    require(isinstance(payload, dict), "invalid")
    allowed = {"soilType", "color", "texture", "ph", "drainage", "organicMatter", "moisture", "notes"}
    require(set(payload) <= allowed, "invalid")
    soil = str(payload.get("soilType", "other"))
    if soil not in SOIL_TYPES:
        soil = "other"
    ph = payload.get("ph")
    if ph in ("", None):
        ph = 0.0
    require(isinstance(ph, (int, float)) and not isinstance(ph, bool) and 0 <= float(ph) <= 14, "ph")
    ph = round(float(ph), 1)

    def choice(value, options, default="unknown"):
        text = str(value or "").strip().casefold()
        return text if text in options else default

    return {
        "soil_type": soil,
        "color": str(payload.get("color", ""))[:80],
        "texture": str(payload.get("texture", ""))[:80],
        "ph": ph,
        "drainage": choice(payload.get("drainage"), DRAINAGE),
        "organic_matter": choice(payload.get("organicMatter"), ORGANIC),
        "moisture": choice(payload.get("moisture"), MOISTURE),
        "notes": str(payload.get("notes", ""))[:400],
    }


def interpret(card: dict) -> dict:
    """Return only observations supported by the supplied values."""
    notes: list[dict] = []
    ph = card["ph"]
    if ph:
        if ph < 5.5:
            notes.append(_note("attention",
                "The soil you reported is strongly acidic. Ask your local extension worker for a soil test before adding any amendment.",
                "আপনি যে মাটির কথা বলেছেন তা বেশ অ্যাসিডিক। কিছু যোগ করার আগে স্থানীয় কৃষি সহায়কের মাটি পরীক্ষা করান।"))
        elif ph < 6.5:
            notes.append(_note("watch",
                "The reported pH is slightly acidic. A soil test is the only reliable way to decide whether anything needs changing.",
                "বলা pH সামান্য অ্যাসিডিক। কিছু বদলাতে হবে কি না তা নির্ভরযোগ্যভাবে জানতে মাটি পরীক্ষা করা ছাড়া উপায় নেই।"))
        elif ph <= 7.5:
            notes.append(_note("good",
                "The pH you reported is in the range where many crops grow well. This is only from your own report, not a lab test.",
                "আপনি যে pH বলেছেন তা অনেক ফসলের জন্য উপযোগী। এটি আপনার নিজের তথ্য, পরীক্ষাগারের ফলাফল নয়।"))
        else:
            notes.append(_note("watch",
                "The reported pH is alkaline. Confirm with a soil test before deciding on any correction.",
                "বলা pH ক্ষারীয়। কোনো সংশোধনের আগে মাটি পরীক্ষা দিয়ে নিশ্চিত করুন।"))

    if card["drainage"] == "poor":
        notes.append(_note("attention",
            "You reported poor drainage. Avoid standing water near the roots, and ask a local adviser what is safe for this crop.",
            "আপনি জল নিষ্কাশন কম বলেছেন। শিকড়ের কাছে জল জমা এড়িয়ে চলুন এবং এই ফসলের জন্য কী নিরাপদ তা স্থানীয় সহায়ককে জিজ্ঞেস করুন।"))
    elif card["drainage"] == "good":
        notes.append(_note("good",
            "You reported good drainage. Keep checking after heavy rain rather than assuming it stays the same.",
            "আপনি ভালো নিষ্কাশন বলেছেন। ভারী বৃষ্টির পরে আবার দেখুন, একই অবস্থা থাকবে ধরে নেবেন না।"))

    if card["organic_matter"] == "low":
        notes.append(_note("watch",
            "You reported low organic matter. Local extension services can advise which locally available organic material suits your crop.",
            "আপনি জৈব পদার্থ কম বলেছেন। আপনার ফসলের জন্য কোন স্থানীয় জৈব উপাদান উপযোগী তা স্থানীয় কৃষি সহায়ক জানাতে পারেন।"))
    elif card["organic_matter"] == "high":
        notes.append(_note("good",
            "You reported high organic matter. This usually supports soil structure, but only a soil test can quantify it.",
            "আপনি জৈব পদার্থ বেশি বলেছেন। এটি সাধারণত মাটির গঠনে সাহায্য করে, তবে পরিমাণ জানতে পরীক্ষা দরকার।"))

    if card["moisture"] == "wet":
        notes.append(_note("watch",
            "You said the soil is wet. Check the soil near the roots before deciding to irrigate again.",
            "আপনি মাটি ভিজে বলেছেন। আবার জল দেওয়ার আগে শিকড়ের কাছের মাটি দেখুন।"))
    elif card["moisture"] == "dry":
        notes.append(_note("watch",
            "You said the soil is dry. From a safe place, check the soil near the roots before irrigating; a dry surface alone is not enough.",
            "আপনি মাটি শুকনো বলেছেন। জল দেওয়ার আগে নিরাপদ স্থান থেকে শিকড়ের কাছের মাটি দেখুন; শুধু ওপরের মাটি শুকনো দেখেই যথেষ্ট নয়।"))

    if card["soil_type"] in {"clay", "sandy", "black", "red", "alluvial"}:
        labels = {
            "clay": ("Clay soil holds water; drainage and root aeration matter.",
                     "কাদামাটি জল ধরে রাখে; নিষ্কাশন ও শিকড়ের বাতাসের ব্যবস্থা গুরুত্বপূর্ণ।"),
            "sandy": ("Sandy soil drains quickly; moisture checks matter.",
                      "বালি মাটি দ্রুত জল কাটায়; আর্দ্রতা দেখা গুরুত্বপূর্ণ।"),
            "black": ("You reported black soil. Confirm its texture and pH locally before planning changes.",
                      "আপনি কালো মাটি বলেছেন। কোনো পরিকল্পনার আগে স্থানীয়ভাবে গঠন ও pH নিশ্চিত করুন।"),
            "red": ("You reported red soil. Confirm its pH and nutrient status locally before planning changes.",
                    "আপনি লাল মাটি বলেছেন। কোনো পরিকল্পনার আগে স্থানীয়ভাবে pH ও পুষ্টি নিশ্চিত করুন।"),
            "alluvial": ("You reported alluvial soil. Local advice should account for your field's drainage and crop.",
                         "আপনি পলিমাটি বলেছেন। স্থানীয় পরামর্শে এই জমির নিষ্কাশন ও ফসলের কথা মিলিয়ে নিন।"),
        }
        en, bn = labels[card["soil_type"]]
        notes.append(_note("info", en, bn))

    if not notes:
        notes.append(_note("info",
            "Add soil type, pH or drainage to get a grounded observation.",
            "নির্ভরযোগ্য পর্যবেক্ষণের জন্য মাটির ধরন, pH বা নিষ্কাশন যোগ করুন।"))

    return {
        "notes": notes,
        "source": "Farmer's own report only. General agronomy guidance, not a lab result or a prescription.",
        "source_bn": "শুধু আপনার নিজের বলা তথ্য। সাধারণ কৃষি নির্দেশনা, পরীক্ষাগারের ফলাফল বা ওষুধের মাত্রা নয়।",
    }
