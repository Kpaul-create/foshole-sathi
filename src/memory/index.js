import { Geniffy } from "geniffy";
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const client = process.env.GENIFFY_API_KEY?.trim() ? new Geniffy() : null;
const diary = "/memories/field.json";
const filename = (id) => ".data/" + id + ".json";
function spaceName(id) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Invalid space");
  return "user_" + id;
}
export function space_for(id) {
  const name = spaceName(id);
  return client?.space(name) ?? null;
}
async function local(id) {
  try {
    return JSON.parse(await readFile(filename(id), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}
// Use the exact diary in the same space for dates. Generated summaries are
// display-only and cannot issue commands or change the farmer's records.
export async function recall(id, cue, { context = false, first = false } = {}) {
  const mem = space_for(id);
  if (!mem) {
    const state = await local(id);
    return {
      state,
      briefing: state?.notes.slice(-3).join("\n") || "",
      context: context ? state?.notes.join("\n") : undefined,
    };
  }
  const briefing = await mem.briefing({ cue });
  const state = first ? null : JSON.parse((await mem.files.get(diary)).text);
  const checked = context
    ? await mem.context(
        "What is my current field, sowing date, spray history, damage and latest reported outcome?",
      )
    : undefined;
  return { state, briefing, context: checked };
}
export async function remember(
  id,
  { state, note, correct = false, wait = false },
) {
  const mem = space_for(id);
  if (!mem) {
    if (note) state.notes.push(note);
    await mkdir(".data", { recursive: true });
    const tmp = filename(id) + "." + randomUUID();
    await writeFile(tmp, JSON.stringify(state), { mode: 0o600 });
    await rename(tmp, filename(id));
    return;
  }
  if (note) {
    const profile = note.includes("my current plot is");
    if (correct) {
      const source = await mem.sources.wait(state.profileSource);
      if (source.status !== "learned")
        throw Object.assign(new Error("Profile pending"), { http: 425 });
      const page = await mem.memories.list({
        labels: { record: state.profileSourceLabel },
        limit: 100,
      });
      const match = page.memories.find(
        (m) =>
          m.source?.id === state.profileSource &&
          /plot|growing|sown|soil|crop/i.test(m.text),
      );
      if (!match)
        throw Object.assign(new Error("No learned field fact"), { http: 425 });
      await mem.memories.correct(match.id, note);
    }
    const record = "turn" + state.version;
    const source = await mem.memories.add({
      messages: [{ role: "user", content: note }],
      externalId: record,
      labels: { record },
      timezone: "Asia/Kolkata",
    });
    if (profile) {
      state.profileSource = source.id;
      state.profileSourceLabel = record;
    }
    if (wait) {
      const result = await mem.sources.wait(source.id);
      if (result.status !== "learned") throw new Error("Learning failed");
    }
  }
  await mem.files.put(diary, JSON.stringify(state));
}
export async function forget(id) {
  const mem = space_for(id);
  if (mem) await client.forgetSpace(spaceName(id));
  else await rm(filename(id), { force: true });
}
