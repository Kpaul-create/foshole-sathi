// Test scenarios only. No pesticide, diagnosis or dosage is inferred.
export const plots = ["north", "pond", "river"];
export const crops = ["paddy", "potato", "jute"];
export const seasons = ["aman", "boro", "aus", "rabi", "kharif"];
export const actions = [
  "spots",
  "spray",
  "better",
  "same",
  "worse",
  "storm",
  "clear",
  "damage",
  "flood",
  "rain",
  "dry",
  "inspect",
];
export const today = () =>
  new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export const shift = (date, n) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export function check(ok, status = 400) {
  if (!ok) throw Object.assign(new Error("Invalid turn"), { http: status });
}
export function profile(input, day) {
  const { plot, crop, sown, season, soil } = input;
  check(
    plots.includes(plot) &&
      crops.includes(crop) &&
      seasons.includes(season) &&
      ["clay", "loam", "sand"].includes(soil),
  );
  check(
    typeof sown === "string" &&
      /^20\d\d-\d\d-\d\d$/.test(sown) &&
      Number.isFinite(Date.parse(sown)) &&
      shift(sown, 0) === sown &&
      sown <= day,
  );
  return { plot, crop, sown, season, soil };
}
export function latest(state, kind) {
  return state.events.findLast((e) => kind.includes(e.kind));
}
export function decide(state) {
  const { day, field, events } = state;
  const storm = latest(state, ["storm", "clear"])?.kind === "storm";
  const last = events.at(-1);
  const spray = latest(state, ["spray", "spots", "better", "same", "worse"]);
  const due = spray?.kind === "spray" ? shift(spray.date, 10) : null;
  const damaged = events.some((e) => ["damage", "flood"].includes(e.kind));
  let next = "report",
    when = day,
    choices = ["spots", "rain", "flood", "storm", "damage", "dry"];
  if (storm) {
    next = damaged ? "shelterDamage" : "shelter";
    choices = ["clear", "damage"];
  } else if (last?.kind === "clear" && damaged) {
    next = "call";
    choices = ["inspect", "storm"];
  } else if (["damage", "flood", "worse", "same"].includes(last?.kind)) {
    next = last.kind === "flood" && field.soil === "clay" ? "water" : "call";
    choices = ["inspect", "storm", "spots"];
  } else if (last?.kind === "rain") {
    next = "rain";
    choices = ["flood", "storm", "inspect"];
  } else if (due) {
    if (day >= due) {
      next = "result";
      choices = ["better", "same", "worse", "storm"];
    } else {
      next = "wait";
      when = due;
      choices = ["worse", "storm", "rain", "damage"];
    }
  } else if (spray?.kind === "spots" && last?.kind === "spots") {
    next = "approval";
    choices = ["spray", "worse", "storm", "rain"];
  } else if (last?.kind === "better") {
    next = "monitor";
    when = shift(last.date, 2);
    if (when <= day) {
      next = "report";
      when = day;
    }
  } else if (last?.kind === "dry") {
    next = "moisture";
    when = shift(last.date, 1);
    if (when <= day) {
      next = "report";
      when = day;
    }
  } else if (last?.kind === "inspect") {
    next = "report";
  } else if (last?.kind === "clear") {
    next = "after";
  }
  return { next, when, choices, due, storm, damaged };
}
export function advance(previous, input) {
  const state = structuredClone(previous);
  const { kind } = input;
  let note,
    correct = false;
  if (kind === "profile") {
    const field = profile(input, state.day);
    correct = !!state.field;
    check(!correct || JSON.stringify(field) !== JSON.stringify(state.field));
    if (correct) {
      check(!decide(state).storm, 409);
      const sameSeason = ["plot", "crop", "sown", "season"].every(
        (k) => field[k] === state.field[k],
      );
      if (!sameSeason) {
        state.archive.push({ field: state.field, events: state.events });
        const returning = state.archive.findIndex((a) =>
          ["plot", "crop", "sown", "season"].every(
            (k) => a.field[k] === field[k],
          ),
        );
        state.events =
          returning < 0 ? [] : state.archive.splice(returning, 1)[0].events;
      }
    }
    state.field = field;
    note =
      "On " +
      state.day +
      " my current plot is " +
      field.plot +
      ", growing " +
      field.crop +
      " (" +
      field.season +
      "), sown " +
      field.sown +
      ", soil " +
      field.soil +
      ".";
  } else {
    check(actions.includes(kind) && decide(state).choices.includes(kind), 409);
    const date = state.day;
    const detail = {
      spots: "I see leaf spots",
      spray:
        "I applied the spray approved by the extension officer for leaf spots",
      better: "Leaf spots have reduced",
      same: "Leaf spots are unchanged",
      worse: "Leaf spots are spreading",
      storm: "I received a cyclone warning",
      clear: "Local authorities have given the all clear",
      damage: "I report storm damage to the crop",
      flood: "I see standing floodwater",
      rain: "I report heavy rain",
      dry: "The soil looks dry",
      inspect: "I am checking the field again",
    }[kind];
    note =
      date +
      " on my " +
      state.field.plot +
      " plot (" +
      state.field.crop +
      "): " +
      detail +
      ".";
    state.events.push({ date, kind });
  }
  state.version++;
  return { state, note, correct, profile: kind === "profile" };
}
