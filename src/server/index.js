import { createServer } from "node:http";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { space_for, recall, remember, forget } from "../memory/index.js";
import { advance, check, decide, today, shift } from "./advice.js";
const live = Boolean(space_for("0".repeat(32)));
const mode = live ? "Geniffy" : "Local";
const cookie = live ? "farm_cloud" : "farm_local";
const locks = new Set();
const hash = (t) => createHash("sha256").update(t).digest("hex");
const session = (t) => ".data/" + cookie + "_" + hash(t);
const token = () => randomBytes(32).toString("hex");
const setCookie = (res, t) =>
  res.setHeader(
    "Set-Cookie",
    cookie +
      "=" +
      t +
      "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
      (t ? 31536000 : 0),
  );
const reply = (res, obj, status = 200) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(obj));
};
async function identify(t) {
  if (!t) return;
  try {
    return await readFile(session(t), "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}
function display(res, state, memory) {
  const { field, events, version, day, archive } = state;
  reply(res, {
    mode,
    field,
    events: memory.context === undefined ? events.slice(-6) : events,
    version,
    day,
    archive: memory.context === undefined ? [] : archive,
    advice: decide(state),
    briefing: memory.context === undefined ? undefined : memory.briefing || "",
    context: memory.context,
  });
}
async function api(req, res) {
  check(
    req.method === "POST" && req.headers["content-type"] === "application/json",
    405,
  );
  check(
    !req.headers.origin || req.headers.origin === "http://" + req.headers.host,
    403,
  );
  let data = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    data += chunk;
    check(data.length < 2048, 413);
  }
  let input;
  try {
    input = JSON.parse(data);
  } catch {
    check(false);
  }
  check(typeof input?.kind === "string");
  const { kind } = input;
  const t = req.headers.cookie?.match(
    new RegExp("(?:^|; *)" + cookie + "=([a-f0-9]{64})(?:;|$)"),
  )?.[1];
  const uid = await identify(t);
  if (!uid) {
    if (kind === "open") return reply(res, { mode, day: today() });
    check(kind === "profile" && input.consent === true, 401);
    const id = randomBytes(16).toString("hex");
    const base = {
      events: [],
      archive: [],
      version: 0,
      day: today(),
      notes: [],
    };
    const turn = advance(base, input);
    const memory = await recall(id, turn.note, { first: true });
    const key = token();
    await mkdir(".data", { recursive: true });
    await writeFile(session(key), id, { flag: "wx", mode: 0o600 });
    try {
      await remember(id, turn);
    } catch (err) {
      await rm(session(key), { force: true });
      try {
        await forget(id);
      } catch (cleanup) {
        console.error(
          "Cleanup failed, X-Request-ID",
          cleanup.requestId ?? "unavailable",
        );
      }
      throw err;
    }
    setCookie(res, key);
    return display(res, turn.state, memory);
  }
  check(!locks.has(uid), 409);
  locks.add(uid);
  try {
    check((await identify(t)) === uid, 401);
    if (kind === "forget") {
      await forget(uid);
      await rm(session(t), { force: true });
      setCookie(res, "");
      return reply(res, { mode, day: today() });
    }
    check(/^[a-z]{1,12}$/.test(kind));
    const memory = await recall(
      uid,
      "Farm visit: " +
        kind +
        ". Current plot, crop, last spray, leaf spots, cyclone damage and outcome.",
      { context: kind === "memory" },
    );
    const state = memory.state;
    check(state, 409);
    if (state.day < today()) state.day = today();
    if (["open", "memory"].includes(kind)) return display(res, state, memory);
    check(state.version === input.version, 409);
    if (kind === "return") {
      const { due, storm } = decide(state);
      check(
        !storm && due && due > state.day && decide(state).next === "wait",
        409,
      );
      state.day = due;
      state.version++;
      await remember(uid, { state });
      return reply(res, { reload: true });
    }
    const turn = advance(state, input);
    await remember(uid, turn);
    display(res, turn.state, memory);
  } finally {
    locks.delete(uid);
  }
}
const types = {
  "index.html": "text/html",
  "app.js": "text/javascript",
  "speech.js": "text/javascript",
  "style.css": "text/css",
  "fields.svg": "image/svg+xml",
  "icon.svg": "image/svg+xml",
};
const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  );
  try {
    check(
      /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ""),
      403,
    );
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/api") return await api(req, res);
    const file = path === "/" ? "index.html" : path.slice(1);
    const audio = /^audio\/[a-zA-Z]+\.mp3$/.test(file);
    check(req.method === "GET" && (Object.hasOwn(types, file) || audio), 404);
    const buf = await readFile(new URL("../app/" + file, import.meta.url));
    res.setHeader(
      "Content-Type",
      audio ? "audio/mpeg" : types[file] + "; charset=utf-8",
    );
    if (!audio && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Vary", "Accept-Encoding");
      return res.end(gzipSync(buf));
    }
    res.end(buf);
  } catch (e) {
    if (!e.http)
      console.error(
        "Service error",
        e.status || e.code || "network",
        "X-Request-ID",
        e.requestId ?? "unavailable",
      );
    reply(res, { error: e.http || 502, requestId: e.requestId }, e.http || 502);
  }
});
server.listen(Number(process.env.PORT || 3030), "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + server.address().port + " • " + mode),
);
