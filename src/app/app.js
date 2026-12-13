const steps = {
  start: [
    "Start with a sample field",
    "নমুনা জমি দিয়ে শুরু করুন",
    "Choose a field and allow the diary to save your test reports.",
    "নমুনা জমি বেছে নিন। শুধু পরীক্ষার তথ্য সঞ্চয় করতে সম্মতি দিন।",
  ],
  report: [
    "What do you see in the field?",
    "জমিতে কী দেখছেন?",
    "Report a change today. Say “patay daag” or tap a picture.",
    "আজ জমির খবর জানান। বলুন, পাতায় দাগ, অথবা নিচের ছবি ছুঁয়ে দিন।",
  ],
  approval: [
    "Leaf spots reported",
    "পাতায় দাগ দেখা গেছে",
    "Ask a local farm officer today if a spray is needed. Spots alone can’t identify the cause.",
    "আজই কৃষি আধিকারিককে জিজ্ঞাসা করুন স্প্রে দরকার কি না। শুধু দাগ দেখে রোগ চেনা যায় না।",
  ],
  wait: [
    "Spray recorded",
    "স্প্রে নথিভুক্ত হয়েছে",
    "Check for new spots ten days after the spray, when field access is safe.",
    "স্প্রে করার দশ দিন পর নিরাপদ হলে পাতায় নতুন দাগ আছে কি না দেখুন।",
  ],
  result: [
    "Did the spots get better?",
    "পাতার দাগ কি কমেছে?",
    "Tell me today if the spots have reduced, stayed the same or spread.",
    "আজ জানান, দাগ কমেছে, একই আছে, নাকি বেড়েছে।",
  ],
  monitor: [
    "Fewer spots reported",
    "দাগ কমেছে",
    "Check the new leaves again in two days if it’s safe.",
    "নিরাপদ হলে দুদিন পরে নতুন পাতায় আবার দাগ দেখুন।",
  ],
  call: [
    "Ask for a field review",
    "জমির অবস্থা জানান",
    "Call your local farm officer today with this field’s history.",
    "আজই স্থানীয় কৃষি আধিকারিককে ফোন করে জমির আগের ও বর্তমান অবস্থা জানান।",
  ],
  shelter: [
    "Cyclone warning reported",
    "ঘূর্ণিঝড়ের সতর্কতা",
    "Follow local shelter or evacuation instructions now. Field visits are on hold.",
    "এখনই প্রশাসনের নিরাপদ আশ্রয় বা এলাকা ছাড়ার নির্দেশ মেনে চলুন। মাঠের কাজ বন্ধ থাকবে।",
  ],
  shelterDamage: [
    "Warning on a damaged plot",
    "ক্ষতিগ্রস্ত জমিতে সতর্কতা",
    "Follow official shelter instructions now, even if the crop is damaged.",
    "ফসলের ক্ষতি হলেও এখনই প্রশাসনের নিরাপদ আশ্রয়ের নির্দেশ মেনে চলুন।",
  ],
  rain: [
    "Heavy rain reported",
    "ভারী বৃষ্টির খবর",
    "Check the official weather bulletin now before planning fieldwork.",
    "মাঠের কাজের আগে এখনই সরকারি আবহাওয়ার বার্তা দেখুন।",
  ],
  water: [
    "Water on clay soil",
    "এঁটেল মাটিতে জল জমেছে",
    "Call the farm officer today about standing water on this clay plot.",
    "এঁটেল জমিতে জল জমার কথা আজই কৃষি আধিকারিককে ফোন করে জানান।",
  ],
  moisture: [
    "Dry soil reported",
    "মাটি শুকনো",
    "Check soil moisture tomorrow morning if the field is safe.",
    "নিরাপদ হলে কাল সকালে মাটির আর্দ্রতা দেখুন।",
  ],
  after: [
    "Official all-clear reported",
    "বিপদ কেটে যাওয়ার খবর",
    "Report any visible crop damage from a safe place today.",
    "আজ নিরাপদ জায়গা থেকে ফসলের কোনো ক্ষতি চোখে পড়লে জানান।",
  ],
};
const $ = (s) => document.querySelector(s);
const main = $("main"),
  modal = $("dialog"),
  toast = $("#toast");
let bn = localStorage.lang !== "en",
  data,
  busy = false,
  timer,
  audio,
  recognizer;
const L = (en, bangla) => (bn ? bangla : en);
const escapeText = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const words = {
  north: ["North field", "উত্তরের জমি"],
  pond: ["Pond field", "পুকুরপাড়ের জমি"],
  river: ["River field", "নদীর ধারের জমি"],
  paddy: ["Paddy", "ধান"],
  potato: ["Potato", "আলু"],
  jute: ["Jute", "পাট"],
  aman: ["Aman", "আমন"],
  boro: ["Boro", "বোরো"],
  aus: ["Aus", "আউশ"],
  rabi: ["Rabi", "রবি"],
  kharif: ["Kharif", "খরিফ"],
  clay: ["Clay", "এঁটেল"],
  loam: ["Loam", "দোআঁশ"],
  sand: ["Sandy", "বেলে"],
  spots: ["Leaf spots", "পাতায় দাগ"],
  rain: ["Heavy rain", "ভারী বৃষ্টি"],
  flood: ["Flooding", "জল জমেছে"],
  storm: ["Cyclone warning", "ঘূর্ণিঝড়ের সতর্কতা"],
  damage: ["Storm damage", "ঝড়ে ক্ষতি"],
  dry: ["Dry soil", "শুকনো মাটি"],
  spray: ["I used the approved spray", "অনুমোদিত স্প্রে করেছি"],
  better: ["Fewer spots", "দাগ কমেছে"],
  worse: ["Spreading", "দাগ বেড়েছে"],
  same: ["No change", "একই আছে"],
  clear: ["Official all-clear", "প্রশাসন বিপদমুক্ত বলেছে"],
  inspect: ["New field check", "জমির নতুন খবর"],
};
const w = (k) => L(...words[k]);
const icons = {
  sound: "M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8M18 4q8 8 0 16",
  mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6",
  calendar:
    "M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M7 14h2m3 0h1m3 0h1M7 17h2m3 0h1",
  field:
    "M3 20h18M2 14q10 0 18 6M22 14q-6 0-10 2M12 14V9Q4 9 5 3q7 0 7 6Q13 3 20 3q0 7-8 7",
  book: "M12 6Q8 3 2 5v15q6-2 10 1q5-3 10-1V5Q16 3 12 6v15",
  edit: "M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4",
  arrow: "M3 12h17m-7-7 7 7-7 7",
  close: "M5 5l14 14M5 19 19 5",
  spots: "M3 21 14 10M6 18C-1 4 14 6 21 2Q22 22 6 18M11 9h.2M16 13h.2M9 16h.2",
  rain: "M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 1 4 4 0 0 1 0 8M10 13l-2 5m7-5-3 8m6-4-1 3",
  storm:
    "M4 9Q6 3 13 3q8 1 7 9a8 8 0 0 1-16 0Q4 5 12 1M20 12Q20 20 10 23M15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0",
  damage: "M5 21 9 14 5 10 12 3M16 3l-4 10h7l-5 8",
  dry: "M12 2v2m0 13v2M3 10h2m14 0h2M5 3l2 2m12-2-2 2M3 21h18M16 10a4 4 0 1 0-8 0 4 4 0 1 0 8 0",
  flood:
    "M2 9q3-4 6 0t6 0 7 0M2 14q3-4 6 0t6 0 7 0M2 19q3-4 6 0t6 0 7 0M12 1v3",
  spray: "M3 4h10v4H3zM7 8v4l-3 3v6h10v-6l-3-3V8M17 4l4-2m-4 5h5m-5 3 4 2",
  better: "M3 12l6 6L21 5",
  same: "M4 9h16M4 15h16",
  worse: "M3 18l6-8 5 4 7-9M14 5h7v7",
  globe:
    "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  clock: "M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 6v6l4 2",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
};
function icon(k) {
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
    (icons[k] || icons.field) +
    '"/></svg>'
  );
}
function btn(id, label, ic = "", cls = "") {
  return (
    '<button type="button" class="' +
    cls +
    '" data-action="' +
    id +
    '">' +
    (ic ? icon(ic) : "") +
    label +
    "</button>"
  );
}
function date(d, year = false) {
  return new Date(d + "T00:00:00").toLocaleDateString(bn ? "bn-IN" : "en-GB", {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
  });
}
function msg(text) {
  clearTimeout(timer);
  toast.textContent = text;
  toast.hidden = false;
  timer = setTimeout(() => (toast.hidden = true), 5400);
}
function stop() {
  audio?.pause();
  window.speechSynthesis?.cancel();
  recognizer?.abort();
  recognizer = null;
}
function showDialog(title, body) {
  modal.innerHTML =
    '<div class="row"><h2>' +
    title +
    "</h2>" +
    btn("close", '<span class="sr">' + L("Close", "বন্ধ") + "</span>", "close") +
    "</div>" +
    body;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function source() {
  return data.mode === "Geniffy"
    ? "Geniffy"
    : L("Local rehearsal", "স্থানীয় ডেমো");
}
function form(field) {
  const select = (id, title, keys) =>
    "<label>" +
    title +
    '<select name="' +
    id +
    '">' +
    keys
      .split(" ")
      .map(
        (k) =>
          '<option value="' +
          k +
          '" ' +
          (field[id] === k ? "selected" : "") +
          ">" +
          w(k) +
          "</option>",
      )
      .join("") +
    "</select></label>";
  return (
    '<form><div class="inputs">' +
    select("plot", L("Plot", "জমি"), "north pond river") +
    select("crop", L("Crop", "ফসল"), "paddy potato jute") +
    select("season", L("Season", "মরসুম"), "aman boro aus rabi kharif") +
    select("soil", L("Soil", "মাটি"), "clay loam sand") +
    "<label>" +
    L("Sown on", "বীজ বোনার তারিখ") +
    '<input name="sown" type="date" min="2000-01-01" required max="' +
    data.day +
    '" value="' +
    field.sown +
    '"></label></div>' +
    (data.field
      ? "<p>" +
        L(
          "A different plot, crop, season or sowing date starts a fresh log. The previous log stays in memory.",
          "জমি, ফসল, মরসুম বা তারিখ পাল্টালে পুরনো খাতা রেখে নতুন খাতা খুলবে।",
        ) +
        "</p>"
      : '<label class="consent"><input type="checkbox" required name="consent">' +
        L(
          "I agree to save this sample field and my test reports in ",
          "নমুনা জমি ও পরীক্ষার তথ্য রাখতে রাজি আছি। স্থান: ",
        ) +
        source() +
        L(". I can erase them anytime.", "। যেকোনো সময় মুছতে পারি।") +
        "</label>") +
    '<button class="primary">' +
    (data.field
      ? L("Save correction", "সংশোধন করুন")
      : L("Open field diary", "জমির খাতা খুলুন")) +
    icon("arrow") +
    "</button></form>"
  );
}
function history(events) {
  return (
    "<ol>" +
    events
      .slice()
      .reverse()
      .map(
        (e) =>
          "<li>" +
          icon(e.kind) +
          "<span>" +
          w(e.kind) +
          "</span><time>" +
          date(e.date) +
          "</time></li>",
      )
      .join("") +
    "</ol>"
  );
}
function describe(f) {
  return (
    w(f.plot) +
    " · " +
    w(f.crop) +
    " · " +
    w(f.season) +
    " · " +
    w(f.soil) +
    " · " +
    date(f.sown, true)
  );
}
// Static training scenarios. This panel never queries a farmer or writes reports.
function village() {
  const samples = [
    {
      name: L("Riverbank", "নদীপাড়"),
      warning: true,
      plots: 12,
      damage: 4,
      prices: [2380, 2450, 1120, 1090, 5370, 5390],
    },
    {
      name: L("High ground", "উঁচু পাড়া"),
      warning: false,
      plots: 9,
      damage: 1,
      prices: [2300, 2290, 1050, 1130, 5480, 5530],
    },
  ];
  showDialog(
    L("Village alerts", "গ্রামের খবর"),
    '<p class="notice">' +
      L(
        "Extension worker exercise. All plots, prices and warnings here are fictional.",
        "কৃষিকর্মীদের অনুশীলন। সব জমি, দাম ও সতর্কতা কাল্পনিক।",
      ) +
      "</p>" +
      "<label>" +
      L("Sample village", "নমুনা গ্রাম") +
      '<select id="village">' +
      samples
        .map((s, i) => '<option value="' + i + '">' + s.name + "</option>")
        .join("") +
      "</select></label>" +
      '<div id="warning"></div><h3>' +
      L("Mandi price alert", "বাজারদরের খবর") +
      '</h3><div class="market"><label>' +
      L("Crop", "ফসল") +
      '<select id="produce">' +
      ["paddy", "potato", "jute"]
        .map((k, i) => '<option value="' + i + '">' + w(k) + "</option>")
        .join("") +
      "</select></label><label>" +
      L("Target ₹ / quintal", "লক্ষ্য ₹ / কুইন্টাল") +
      '<input type="number" id="target" min="1" max="99999" value="2400"></label></div><p id="price" aria-live="polite"></p><a target="_blank" rel="noreferrer" href="https://sachet.ndma.gov.in/">' +
      L("Check official warnings at SACHET", "সরকারি সতর্কতা দেখুন") +
      "</a>",
  );
  function refresh() {
    const sample = samples[Number($("#village").value)];
    const idx = 2 * Number($("#produce").value);
    const prev = sample.prices[idx],
      current = sample.prices[idx + 1],
      target = $("#target").valueAsNumber;
    $("#warning").innerHTML =
      "<h3>" +
      icon(sample.warning ? "storm" : "field") +
      " " +
      (sample.warning
        ? L("Mock cyclone warning", "নমুনা ঘূর্ণিঝড়ের সতর্কতা")
        : L("No mock warning", "নমুনা সতর্কতা নেই")) +
      "</h3><p>" +
      L(
        sample.damage + " of " + sample.plots + " sample plots report damage. ",
        sample.plots + "টি নমুনা জমির মধ্যে " + sample.damage + "টিতে ক্ষতি। ",
      ) +
      (sample.warning
        ? L(
            "Pause field visits now and follow official instructions.",
            "এখন মাঠের কাজ বন্ধ রেখে সরকারি নির্দেশ মানুন।",
          )
        : L("Call affected growers today.", "আজ ক্ষতিগ্রস্ত চাষিদের ফোন করুন।")) +
      "</p>";
    $("#price").textContent =
      L("Sample price ₹", "নমুনা দর ₹") +
      current +
      L(" per quintal, previously ₹", " প্রতি কুইন্টাল, আগে ₹") +
      prev +
      ". " +
      (!$("#target").checkValidity() || !target
        ? L("Enter a valid target.", "সঠিক লক্ষ্য লিখুন।")
        : current >= target
          ? L("Target reached.", "লক্ষ্য পূরণ হয়েছে।")
          : L("Below target.", "লক্ষ্যের নিচে।"));
  }
  $("#village").onchange = refresh;
  $("#target").oninput = refresh;
  $("#produce").onchange = () => {
    $("#target").value = [2400, 1100, 5500][Number($("#produce").value)];
    refresh();
  };
  refresh();
}
function memory() {
  showDialog(
    L("What do you remember?", "কী মনে আছে?"),
    "<p>" +
      source() +
      " · " +
      L("Sample records only", "শুধু নমুনা তথ্য") +
      "</p><h3>" +
      describe(data.field) +
      "</h3>" +
      history(data.events) +
      data.archive
        .slice()
        .reverse()
        .map(
          (a) =>
            "<details><summary>" +
            describe(a.field) +
            "</summary>" +
            history(a.events) +
            "</details>",
        )
        .join("") +
      "<details><summary>" +
      L("View original memory notes", "মূল নোট দেখুন") +
      "</summary><h4>briefing()</h4><pre>" +
      escapeText(data.briefing || L("Nothing learned yet.", "এখনও তথ্য নেই।")) +
      "</pre><h4>context()</h4><pre>" +
      escapeText(data.context) +
      "</pre></details>" +
      btn("delete", L("Forget me", "সব তথ্য মুছুন"), "lock", "danger"),
  );
}
function render() {
  document.documentElement.lang = bn ? "bn" : "en";
  const f = data.field;
  $("header").innerHTML =
    '<nav><strong><img src="icon.svg" alt="">' +
    L("Foshole Sathi", "ফসলে সাথী") +
    "</strong><div>" +
    (f ? btn("memory", L("Memory", "স্মৃতি"), "book") : "") +
    btn("lang", L("বাংলা", "English"), "globe", "outline") +
    "</div></nav>";
  const s = data.advice?.next || "start";
  const step = steps[s];
  const listen = btn("listen", L("Listen", "শুনুন"), "sound", "listen");
  const banner =
    '<section class="banner"><div><span>' +
    icon("calendar") +
    date(data.day, true) +
    " · " +
    L("Demo", "ডেমো") +
    "</span><h1>" +
    (f ? w(f.plot) : L("Your field diary", "আপনার জমির খাতা")) +
    "</h1>" +
    (f
      ? "<span>" +
        w(f.crop) +
        " · " +
        w(f.season) +
        " · " +
        w(f.soil) +
        "</span><small>" +
        L("Sown ", "বোনা হয়েছে ") +
        date(f.sown, true) +
        "</small>"
      : "<span>" +
        L(
          "Bengali voice guidance for each plot",
          "প্রতি জমির জন্য বাংলায় পরামর্শ",
        ) +
        "</span>") +
    "</div></section>";
  if (!f) {
    const sown = new Date(Date.parse(data.day) - 32 * 86400000)
      .toISOString()
      .slice(0, 10);
    main.innerHTML =
      banner +
      '<section class="setup"><div class="row"><h2>' +
      step[+bn] +
      "</h2>" +
      listen +
      "</div>" +
      form({ sown, season: "boro" }) +
      "</section>";
  } else {
    const { choices, when, next, storm } = data.advice;
    const appointment =
      when > data.day
        ? btn(
            "calendar",
            L("Save reminder", "তারিখ রাখুন"),
            "calendar",
            "calendar",
          )
        : "";
    const ret =
      next === "wait"
        ? btn(
            "return",
            L("Demo · Return on ", "ডেমো · ফিরে আসুন ") +
              date(when) +
              icon("arrow"),
            "",
            "jump",
          )
        : "";
    const last = data.events.findLast((e) => e.kind === "spray");
    const proof =
      last && ["wait", "result", "monitor"].includes(next)
        ? '<div class="proof">' +
          icon("book") +
          source() +
          " · " +
          L("Sprayed ", "স্প্রে করেছেন ") +
          date(last.date) +
          " · " +
          w(f.crop) +
          "</div>"
        : "";
    main.innerHTML =
      banner +
      '<div class="desk"><section class="advice ' +
      (storm ? "alert" : "") +
      '"><div class="row"><b class="when">' +
      icon("clock") +
      (when === data.day ? L("Today", "আজ") : date(when, true)) +
      "</b>" +
      listen +
      "</div>" +
      proof +
      "<h2>" +
      step[+bn] +
      "</h2><p>" +
      step[2 + +bn] +
      "</p>" +
      ret +
      appointment +
      btn("mic", L("Speak in Bengali", "বাংলায় বলুন"), "mic", "primary voice") +
      '<div class="choices">' +
      choices.map((k) => btn(k, w(k), k, "report " + k)).join("") +
      "</div></section>" +
      '<aside><div class="row"><h2>' +
      icon("book") +
      L("Field diary", "জমির খাতা") +
      "</h2>" +
      (!storm ? btn("edit", L("Edit field", "সংশোধন"), "edit") : "") +
      "</div>" +
      history(data.events.slice(-4)) +
      '<div class="seed">' +
      icon("field") +
      L("Sown · ", "বোনা হয়েছে · ") +
      w(f.crop) +
      "<time>" +
      date(f.sown) +
      "</time></div>" +
      btn(
        "memory",
        L("What do you remember?", "কী মনে আছে?") + icon("arrow"),
        "",
        "more",
      ) +
      "</aside></div>";
  }
  main.insertAdjacentHTML(
    "beforeend",
    '<div class="extension">' +
      btn(
        "village",
        L("Village alerts · Exercise", "গ্রামের খবর · অনুশীলন"),
        "field",
      ) +
      "</div><footer>" +
      icon("lock") +
      source() +
      " · " +
      L(
        "Test data only. Weather reports are simulated.",
        "শুধু নমুনা তথ্য। আবহাওয়ার খবর কাল্পনিক।",
      ) +
      "</footer>",
  );
}

async function send(kind, extra = {}) {
  if (busy) return;
  stop();
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  const progress = setTimeout(
    () => msg(L("Working on your diary…", "খাতা খুলছি…")),
    400,
  );
  try {
    const response = await fetch("/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, version: data?.version, ...extra }),
    });
    const out = await response.json();
    if (!response.ok) {
      if (
        response.status === 401 ||
        (response.status === 409 && kind !== "open")
      ) {
        location.reload();
        return;
      }
      const error =
        response.status === 425
          ? L(
              "Still learning the field. Retry in a minute.",
              "জমির তথ্য শিখছি। এক মিনিট পরে চেষ্টা করুন।",
            )
          : response.status === 400
            ? L("Change a field or check the date.", "তথ্য বদলান বা তারিখ দেখুন।")
            : L(
                "Could not reach memory. Check your connection and retry.",
                "যোগাযোগ হয়নি। সংযোগ দেখে আবার চেষ্টা করুন।",
              );
      throw Error(error + (out.requestId ? " · " + out.requestId : ""));
    }
    if (out.reload) {
      location.reload();
      return;
    }
    data = out;
    modal.close();
    toast.hidden = true;
    render();
    if (kind === "memory") memory();
    else if (kind !== "open") {
      window.scrollTo({ top: 0, behavior: "instant" });
      if (bn && data.field) listen();
    }
  } catch (e) {
    const message = e.message || L("Try again", "আবার চেষ্টা করুন");
    if (!data)
      main.innerHTML =
        "<p>" +
        escapeText(message) +
        "</p>" +
        btn("open", L("Retry", "আবার চেষ্টা করুন"), "arrow", "primary");
    if (modal.open) {
      modal.querySelector(".err")?.remove();
      modal.insertAdjacentHTML(
        "beforeend",
        '<p class="err">' + escapeText(message) + "</p>",
      );
    } else msg(message);
  } finally {
    clearTimeout(progress);
    busy = false;
    document.body.removeAttribute("aria-busy");
  }
}
function listen() {
  stop();
  const k = data.advice?.next || "start";
  if (bn) {
    audio = new Audio("/audio/" + k + ".mp3");
    audio.play().catch(() => msg("শুনতে আবার চাপুন"));
  } else if (window.speechSynthesis) {
    const speech = new SpeechSynthesisUtterance(
      steps[k][0] + ". " + steps[k][2],
    );
    speech.lang = "en-IN";
    speechSynthesis.speak(speech);
  } else msg("No system voice. Switch to বাংলা for recorded prompts.");
}
function record() {
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition)
    return msg(
      L(
        "Voice input unavailable. Tap a report below.",
        "কথা শোনা যাচ্ছে না। নিচের ছবি চাপুন।",
      ),
    );
  stop();
  const r = (recognizer = new Recognition());
  r.lang = "bn-IN";
  r.onstart = () => msg(L("Listening…", "শুনছি…"));
  r.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    const phrases = {
      spots: /দাগ|ছোপ/,
      rain: /বৃষ্টি/,
      storm: /ঘূর্ণি|সতর্ক/,
      damage: /ক্ষতি/,
      flood: /জল|পানি|বন্যা/,
      dry: /শুক|শুষ্ক/,
      spray: /স্প্রে|স্প্রে করেছি/,
      better: /কম|ভালো/,
      worse: /বাড়|বেড়|ছড়/,
      same: /একই|বদলায়নি/,
      clear: /বিপদমুক্ত|কেটে গেছে/,
      inspect: /নতুন|দেখেছি/,
    };
    const hit = data.advice.choices.find((k) => phrases[k].test(transcript));
    toast.hidden = true;
    if (hit) confirmReport(hit, transcript);
    else msg(L("Couldn’t match that. Tap a report.", "বুঝিনি। নিচের ছবি চাপুন।"));
  };
  r.onerror = () =>
    msg(
      L("Voice input failed. Tap a report.", "কথা শোনা যায়নি। নিচের ছবি চাপুন।"),
    );
  r.onend = () => {
    recognizer = null;
  };
  try {
    r.start();
  } catch {
    msg(L("Use the buttons below.", "নিচের ছবি চাপুন।"));
  }
}
function confirmReport(k, transcript = "") {
  showDialog(
    L("Save this report?", "এই খবর রাখব?"),
    "<p>" +
      escapeText(transcript) +
      "</p><h3>" +
      w(k) +
      "</h3><p>" +
      w(data.field.plot) +
      " · " +
      date(data.day, true) +
      "</p>" +
      btn(
        "confirm-" + k,
        L("Confirm report", "নিশ্চিত করুন"),
        "better",
        "primary",
      ),
  );
}
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const input = Object.fromEntries(new FormData(e.target));
  send("profile", { ...input, consent: input.consent === "on" });
});
document.addEventListener("click", (e) => {
  const a = e.target.closest("button")?.dataset.action;
  if (!a || busy) return;
  stop();
  if (a === "lang") {
    bn = !bn;
    localStorage.lang = bn ? "bn" : "en";
    render();
    return;
  }
  if (a === "close") return modal.close();
  if (a === "village") return village();
  if (a === "calendar") return downloadReminder();
  if (a === "listen") return listen();
  if (a === "mic")
    return showDialog(
      L("Bengali voice input", "বাংলায় বলুন"),
      "<p>" +
        L(
          "Your browser may send speech to its voice service. Use only sample phrases. We save only the report you confirm.",
          "ব্রাউজার শব্দ তার পরিষেবায় পাঠাতে পারে। শুধু নমুনা কথা বলুন। নিশ্চিত করা খবরটুকুই রাখি।",
        ) +
        "</p><p>" +
        data.advice.choices.map((k) => words[k][1]).join(" · ") +
        "</p>" +
        btn("record", L("Start microphone", "মাইক চালু করুন"), "mic", "primary"),
    );
  if (a === "record") {
    modal.close();
    return record();
  }
  if (a === "edit")
    return showDialog(L("Edit field", "জমি সংশোধন"), form(data.field));
  if (a === "delete")
    return showDialog(
      L("Erase all fields?", "সব তথ্য মুছবেন?"),
      "<p>" +
        L(
          "This permanently deletes all reports and saved memory for this profile.",
          "এই খাতার সব তথ্য চিরতরে মুছে যাবে।",
        ) +
        "</p>" +
        btn("forget", L("Erase permanently", "সব মুছুন"), "lock", "danger"),
    );
  if (["spray", "clear"].includes(a)) return confirmReport(a);
  send(a.replace("confirm-", ""));
});
// The browser creates this file only on request. No external calendar service.
function downloadReminder() {
  const day = data.advice.when.replaceAll("-", "");
  const stamp =
    new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const title = L("Check field", "জমি দেখুন");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Team Android//Foshole Sathi//EN",
    "BEGIN:VEVENT",
    "UID:" + crypto.randomUUID() + "@foshole.local",
    "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + day,
    "SUMMARY:" + title + " (" + data.field.plot + ")",
    "DESCRIPTION:Demo only. Check official warnings before fieldwork.",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  const link = document.createElement("a");
  link.download = "field-" + day + ".ics";
  link.href = URL.createObjectURL(
    new Blob([lines.join("\r\n")], { type: "text/calendar" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
send("open");
