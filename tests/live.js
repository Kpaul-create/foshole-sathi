import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { remember, recall, forget, space_for } from "../src/memory/index.js";
import { advance, decide, today, shift } from "../src/server/advice.js";
test("Geniffy • isolated save, wait, return, retrieve, correct, erase", async () => {
  const id = randomBytes(16).toString("hex");
  assert.ok(space_for(id), "Set GENIFFY_API_KEY in .env");
  const day = today();
  const field = {
    kind: "profile",
    plot: "north",
    crop: "paddy",
    season: "aman",
    soil: "clay",
    sown: shift(day, -32),
  };
  try {
    console.log("Opening empty test space");
    await recall(id, "My farm plot", { first: true });
    const turn = advance(
      { day, events: [], archive: [], version: 0, notes: [] },
      field,
    );
    console.log("Saving profile and waiting for learning");
    await remember(id, { ...turn, wait: true });
    const read = await recall(id, "What crop is in my north plot?");
    assert.match(read.briefing, /paddy|rice/i);
    assert.equal(read.state.field.plot, "north");
    console.log("Profile retrieved");
    const spots = advance(read.state, { kind: "spots" });
    await remember(id, spots);
    const spray = advance((await recall(id, "Leaf spots on paddy")).state, {
      kind: "spray",
    });
    await remember(id, { ...spray, wait: true });
    const back = await recall(id, "Did I use a spray for leaf spots?", {
      context: true,
    });
    assert.match(back.briefing + " " + back.context, /spray|leaf spots/i);
    assert.equal(back.state.events.at(-1).kind, "spray");
    assert.ok(back.context);
    back.state.day = shift(day, 10);
    assert.equal(decide(back.state).next, "result");
    const result = advance(back.state, { kind: "better" });
    await remember(id, result);
    console.log("Spray retrieved and result saved");
    const change = advance((await recall(id, "Update my current plot")).state, {
      ...field,
      plot: "pond",
    });
    await remember(id, change);
    assert.equal((await recall(id, "Current plot")).state.field.plot, "pond");
    console.log("Correction retrieved");
  } catch (e) {
    console.error("Geniffy", e.status, e.code, "X-Request-ID", e.requestId);
    throw Error("Check stage and request ID above: " + e.name);
  } finally {
    await forget(id);
    console.log("Erased disposable test space");
  }
});
