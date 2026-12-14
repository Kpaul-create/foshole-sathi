// Speech only proposes a visible choice. The farmer confirms it before saving.
const patterns = {
  en: {
    spots: /\b(spots?|lesions?)\b/,
    rain: /\brain(ing|fall)?\b/,
    storm: /\b(cyclone|warning)\b/,
    damage: /\bdamaged?\b/,
    flood: /\b(flood(ing|ed)?|waterlog(ged|ging)|standing water)\b/,
    dry: /\bdry\b/,
    spray:
      /\b(i|we)( have|'ve)? (sprayed|(used|applied) (the |an? )?(approved )?spray)\b/,
    better: /\b(better|fewer|less|improv\w*|reduc\w*)\b/,
    worse: /\b(spread\w*|more|worse\w*)\b/,
    same: /\b(same|unchanged)\b/,
    clear: /\bofficial all[ -]clear\b/,
    inspect: /\b(check|inspect)(ed)?\b/,
  },
  bn: {
    spots: /দাগ|ছোপ/,
    rain: /বৃষ্টি/,
    storm: /ঘূর্ণি|সতর্ক/,
    damage: /ক্ষতি/,
    flood: /জল জম|পানি জম|বন্যা/,
    dry: /শুক|শুষ্ক/,
    spray: /স্প্রে (করেছি|করলাম|করা হয়েছে)/,
    better: /কম|ভালো|ভাল হয়েছে/,
    worse: /বাড়|বেড়|ছড়/,
    same: /একই/,
    clear: /প্রশাসন বিপদমুক্ত বলেছে|সরকারি সতর্কতা উঠে গেছে/,
    inspect: /নতুন|দেখেছি/,
  },
};

const normalize = (value) =>
  value
    .normalize("NFC")
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/\s+/g, " ")
    .trim();

export function matchReport(transcript, language, choices, label) {
  const text = normalize(transcript)
    .replace(/[,।.!;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text.includes("?")) return;
  const exact = choices.find((key) => text === normalize(label(key)));
  if (exact) return exact;

  // Negated or ambiguous reports should fall back to the picture buttons.
  // "No improvement" can mean either no change or a worsening condition.
  if (language === "en") {
    if (choices.includes("same") && /^(there('s| is) )?no change$/.test(text))
      return "same";
    if (
      /\b(no|not|never|unsure|maybe|should|might|will|can|could|did|without)\b|n't\b/.test(
        text,
      )
    )
      return;
  } else {
    if (choices.includes("same") && /^(কিছু |দাগ )?বদলায়নি$/.test(text))
      return "same";
    if (
      /(^|\s)(না|নেই|নয়|হয়তো|কি|কী|নাকি)(?=\s|$)|নি(?=\s|$)/.test(
        text.replaceAll("পানি", "জল"),
      )
    )
      return;
  }
  const matches = choices.filter((key) => patterns[language][key]?.test(text));
  if (matches.length === 1) return matches[0];
}
