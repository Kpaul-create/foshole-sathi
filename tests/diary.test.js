import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { advance, decide, shift, today } from "../src/server/advice.js";
const field = {
  kind: "profile",
  plot: "north",
  soil: "clay",
  crop: "paddy",
  season: "boro",
  sown: "2025-11-12",
};
const init = () =>
  advance(
    { day: "2025-12-25", version: 0, archive: [], events: [], notes: [] },
    field,
  ).state;
const act = (s, ...list) =>
  list.reduce((state, kind) => advance(state, { kind }).state, s);
test("Advice is not a spray. Explicit confirmation sets the ten-day deadline across years", () => {
  const spots = act(init(), "spots");
  assert.equal(decide(spots).due, null);
  assert.throws(() => act(spots, "better"));
  const sprayed = act(spots, "spray");
  assert.equal(decide(sprayed).when, "2026-01-04");
  assert.throws(() => act(sprayed, "better"));
  sprayed.day = "2026-01-04";
  assert.equal(decide(sprayed).next, "result");
  assert.equal(decide(act(sprayed, "better")).when, "2026-01-06");
  for (const k of ["same", "worse"])
    assert.equal(decide(act(sprayed, k)).next, "call");
});
test("Warning overrides visits and plot switches until an official all-clear", () => {
  const s = act(init(), "spots", "spray", "damage", "storm");
  assert.equal(decide(s).next, "shelterDamage");
  assert.throws(() => act(s, "spray"));
  assert.throws(() => advance(s, { ...field, plot: "river" }));
  assert.equal(decide(act(s, "clear")).next, "call");
  assert.equal(decide(act(init(), "flood")).next, "water");
});
test("Different seasons archive the previous log and isolate the new plot", () => {
  const s = act(init(), "spots", "spray");
  const change = advance(s, { ...field, season: "aman", plot: "pond" });
  assert.equal(change.correct, true);
  assert.equal(change.state.archive[0].events.length, 2);
  assert.equal(decide(change.state).due, null);
  assert.equal(decide(advance(change.state, field).state).due, "2026-01-04");
  assert.equal(
    decide(advance(s, { ...field, soil: "loam" }).state).due,
    "2026-01-04",
  );
});
test("Invalid dates and arbitrary plot names rejected", () => {
  for (const sown of ["2025-02-29", "2026-01-01", "yesterday"])
    assert.throws(() => advance(init(), { ...field, sown }));
  assert.throws(() => advance(init(), { ...field, plot: "<script>" }));
});
test("HTTP isolation, consent, retries, stale writes, return, erasure and key boundaries", async (t) => {
  const proc = spawn(process.execPath, ["src/server/index.js"], {
    env: { ...process.env, GENIFFY_API_KEY: "", PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });

  const url = String((await once(proc.stdout, "data"))[0]).split(" ")[0];
  async function send(cookie, input, status = 200, origin = url) {
    const r = await fetch(url + "/api", {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = await r.json();
    assert.equal(r.status, status, JSON.stringify(body));
    return { cookie: r.headers.get("set-cookie")?.split(";")[0], ...body };
  }
  await send("", field, 401);
  await send("", field, 403, "https://invalid.example");
  const a = await send("", { ...field, consent: true, userId: "shared" });
  const b = await send("", {
    ...field,
    plot: "pond",
    consent: true,
    userId: "shared",
  });
  t.after(async () => {
    for (const cookie of [a.cookie, b.cookie])
      await send(cookie, { kind: "forget" }).catch(() => {});
    proc.kill();
  });
  assert.notEqual(a.cookie, b.cookie);
  await send(a.cookie, { kind: "spots", version: 1 });
  await send(a.cookie, { kind: "spots", version: 1 }, 409);
  await send(a.cookie, { kind: "spray", version: 2 });
  const bLog = await send(b.cookie, { kind: "memory" });
  assert.equal(bLog.events.length, 0);
  assert.ok(!bLog.context.includes("north"));
  await send(a.cookie, { kind: "return", version: 3 });
  const back = await send(a.cookie, { kind: "open" });
  assert.equal(back.day, shift(today(), 10));
  assert.equal(back.advice.next, "result");
  assert.equal(back.briefing, undefined);
  assert.match(
    (await send(a.cookie, { kind: "memory" })).briefing,
    /applied the spray/,
  );
  await send(a.cookie, { kind: "better", version: 4 });
  await send(a.cookie, { kind: "forget" });
  assert.equal((await send(a.cookie, { kind: "open" })).field, undefined);
  assert.equal((await send(b.cookie, { kind: "open" })).field.plot, "pond");
  for (const path of [
    "/.env",
    "/src/memory/index.js",
    "/package.json",
    "/.data/",
    "/server/index.js",
  ])
    assert.equal((await fetch(url + path)).status, 404);
  for (const path of ["/", "/app.js", "/speech.js", "/style.css"]) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200, path);
    assert.doesNotMatch(await response.text(), /GENIFFY_API_KEY/);
  }
  await t.test(
    "Every diary prompt has distinct Bengali and English audio",
    async () => {
      async function audio(name) {
        const res = await fetch(url + "/audio/" + name + ".mp3");
        assert.equal(res.status, 200, name);
        assert.equal(res.headers.get("content-type"), "audio/mpeg", name);
        const clip = Buffer.from(await res.arrayBuffer());
        assert.ok(clip.length > 0, name);
        return clip;
      }
      for (const prompt of [
        "start",
        "report",
        "approval",
        "wait",
        "result",
        "after",
        "monitor",
        "rain",
        "moisture",
        "water",
        "shelter",
        "shelterDamage",
        "call",
      ]) {
        const [bn, en] = await Promise.all([
          audio(prompt),
          audio("en" + prompt),
        ]);
        assert.ok(!bn.equals(en), prompt);
      }
    },
  );
});
