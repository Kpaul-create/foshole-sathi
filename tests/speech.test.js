import test from "node:test";
import assert from "node:assert/strict";
import { matchReport } from "../src/app/speech.js";

const field = ["spots", "rain", "flood", "storm", "damage", "dry"];
const results = ["better", "same", "worse", "storm"];
const approval = ["spray", "worse", "storm", "rain"];
const warning = ["clear", "damage"];
const match = (phrase, choices) =>
  matchReport(
    phrase,
    /[\u0980-\u09ff]/.test(phrase) ? "bn" : "en",
    choices,
    (key) => key,
  );

test("English and Bengali speech use only choices on the current screen", () => {
  for (const [choices, key, en, bn] of [
    [field, "spots", "I see leaf spots.", "পাতায় দাগ আছে।"],
    [field, "rain", "Heavy rain", "ভারী বৃষ্টি"],
    [field, "damage", "Storm damage", "ঝড়ে ক্ষতি"],
    [field, "flood", "The field is flooded", "পানি জমেছে"],
    [field, "dry", "Dry soil", "শুকনো মাটি"],
    [field, "storm", "Cyclone warning", "ঘূর্ণিঝড়ের সতর্কতা"],
    [results, "better", "The spots improved!", "দাগ কমেছে"],
    [results, "same", "No change", "একই আছে"],
    [results, "worse", "More spots", "দাগ বেড়েছে"],
    [approval, "spray", "I applied the spray", "আমি স্প্রে করেছি"],
    [warning, "clear", "Official all clear", "প্রশাসন বিপদমুক্ত বলেছে"],
  ]) {
    assert.equal(match(en, choices), key, en);
    assert.equal(match(bn, choices), key, bn);
  }
  assert.equal(match("I applied the spray", field), undefined);
  assert.equal(match("দাগ বেড়েছে", warning), undefined);
  assert.equal(
    matchReport("  My Report. ", "en", ["spots"], () => "My report"),
    "spots",
  );
});

test("Negated, conflicting and uncertain speech falls back to the tap controls", () => {
  for (const [choices, ...phrases] of [
    [
      results,
      "No improvement",
      "Not better",
      "The spots haven’t reduced",
      "দাগ কমেনি",
      "দাগ বাড়েনি",
      "ভালো হয়নি",
    ],
    [
      approval,
      "I didn't spray",
      "Should I spray?",
      "I may spray",
      "স্প্রে করিনি",
      "স্প্রে করেছি কি না",
    ],
    [
      warning,
      "No official all clear",
      "Official all clear?",
      "প্রশাসন বিপদমুক্ত বলেনি",
    ],
    [
      field,
      "dry soil and heavy rain",
      "drain",
      "বৃষ্টি আর বন্যা",
      "জল জমেনি",
      "দাগ নেই",
    ],
  ]) {
    for (const text of phrases)
      assert.equal(match(text, choices), undefined, text);
  }
});
