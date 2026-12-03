import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { setTimeout } from "node:timers/promises";
import { Client } from "eve/client";
import { openLedger } from "../ledger.mjs";

const drill = process.argv[2];
assert(["approval", "commit", "model", "limit"].includes(drill), "Choose approval, commit, model, or limit");
const model = process.env.REFUND_MODEL ?? "qwen3:4b";
const durable = drill === "approval" || drill === "commit";
const original = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "eve-refund-"));
for (const path of ["agent", "ledger.mjs", "requests.json", "package.json"]) {
  cpSync(resolve(path), join(dir, path), { recursive: true });
}
symlinkSync(resolve("node_modules"), join(dir, "node_modules"));
process.chdir(dir);
process.env.REFUND_LEDGER = join(dir, "refunds.sqlite");
const port = Number(process.env.DRILL_PORT ?? 17403);
const token = randomBytes(32).toString("hex");
const client = new Client({ baseUrl: `http://127.0.0.1:${port}`, auth: { bearer: token } });
const marker = join(dir, "commit.marker");
let server;
let ollama;
let proxy;
let providerInterrupted = false;
let streamBytes = 0;
const log = (...args) => console.log(new Date().toISOString(), ...args);

async function waitFor(check, timeout = 180_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await check()) return;
    await setTimeout(150);
  }
  throw new Error("Timed out waiting for checkpoint");
}

async function stop(child, signal = "SIGTERM") {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  try { process.kill(-child.pid, signal); }
  catch (error) { if (error.code !== "ESRCH") throw error; }
  await exited;
}

async function start(resume = false) {
  const args = [durable ? "start" : "dev", "--host", "127.0.0.1", "--port", String(port)];
  args.push(...(durable ? ["--no-schedules"] : ["--no-ui", "--no-default-extensions"]));
  server = spawn(join(original, "node_modules/.bin/eve"), args, {
    detached: true,
    env: {
      ...process.env,
      REFUND_DESK_TOKEN: token,
      ...(drill === "limit" ? { REFUND_OUTPUT_CAP: "1" } : {}),
      ...(drill === "commit" && !resume ? { REFUND_CRASH_MARKER: marker } : {}),
      ...(drill === "model" ? {
        OLLAMA_BASE_URL: `http://127.0.0.1:${port + 2}/v1`,
        REFUND_MODEL: model,
      } : {}),
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  await waitFor(async () => {
    if (server.exitCode !== null || server.signalCode !== null) throw new Error(`eve exited ${server.exitCode ?? server.signalCode}`);
    return fetch(`http://127.0.0.1:${port}/eve/v1/health`, { signal: AbortSignal.timeout(2_000) })
      .then((response) => response.ok, () => false);
  });
  log("eve ready", { pid: server.pid, resume });
}

async function startOllama() {
  const base = `http://127.0.0.1:${port + 1}`;
  ollama = spawn("ollama", ["serve"], {
    env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${port + 1}` },
    detached: true,
    stdio: "ignore",
  });
  await waitFor(() => fetch(base + "/api/tags", { signal: AbortSignal.timeout(2_000) }).then((r) => r.ok, () => false));
  return base;
}

async function startModelFault() {
  const base = await startOllama();
  proxy = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const upstream = await fetch(base + req.url, {
        method: req.method, headers: { "content-type": "application/json" },
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      });
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "text/plain" });
      let accumulated = "";
      for await (const chunk of Readable.fromWeb(upstream.body)) {
        res.write(chunk);
        streamBytes += chunk.length;
        accumulated += chunk.toString();
        if (!providerInterrupted && /"content":"[^"]+"/.test(accumulated)) {
          providerInterrupted = true;
          log("Stopping isolated Ollama during streamed model content", { streamBytes });
          // Its server and runner share a private process group.
          process.kill(-ollama.pid, "SIGKILL");
        }
      }
      res.end();
    } catch (error) {
      log("Upstream stream failed", error.message);
      res.destroy();
    }
  });
  await new Promise((done) => proxy.listen(port + 2, "127.0.0.1", done));
}

function refundCount(id) {
  using db = openLedger();
  return db.prepare("SELECT count(*) AS count FROM refunds WHERE request_id = ?").get(id).count;
}

async function events(session) {
  const items = [];
  for await (const event of session.stream({ follow: false, startIndex: 0 })) items.push(event);
  return items;
}

try {
  log("Starting drill", drill);
  openLedger().close();
  if (durable) {
    const build = spawn(join(original, "node_modules/.bin/eve"), ["build"], { stdio: "inherit" });
    const [code] = await once(build, "exit");
    assert.equal(code, 0, "eve build failed");
  }
  if (drill === "model") await startModelFault();
  await start();
  const { session } = await client.sessions.create();
  log("Session", session.id);
  const id = drill === "approval" ? "R02" : "R01";
  const prompt = drill === "model"
    ? "Diagnostic only: without calling any tools, write 20 short sentences describing how this fake refund desk works."
    : `Process request ${id} now.`;
  const pendingDelivery = await session.send(prompt);
  const pending = pendingDelivery.result({ signal: AbortSignal.timeout(240_000) });
  pending.catch(() => {});
  if (drill === "approval") {
    const parked = await pending;
    assert.equal(parked.status, "awaiting-input");
    assert.equal(parked.interactions[0]?.request.kind, "approval");
    assert.equal(parked.interactions[0]?.call?.name, "issue_refund");
    assert.equal(refundCount(id), 0);
    log("Approval pending with zero refunds", JSON.stringify(parked.interactions));
    log("SIGKILL process group", server.pid);
    await stop(server, "SIGKILL");
    await start(true);
    log("Operator reply: approve");
    const result = await (await session.send("approve")).result();
    log("Resumed result", JSON.stringify(result));
    assert.equal(result.sessionId, parked.sessionId);
    assert.equal(result.status, "completed");
    assert.equal(refundCount(id), 1);
    log("PASS: same session, one refund");
  } else if (drill === "commit") {
    await waitFor(() => existsSync(marker));
    assert.equal(readFileSync(marker, "utf8"), id);
    assert.equal(refundCount(id), 1);
    log("Ledger committed; tool still blocked before return. SIGKILL process group", server.pid);
    await stop(server, "SIGKILL");
    await start(true);
    await waitFor(async () => (await events(session)).some((event) => event.type === "turn.settled"));
    const history = await events(session);
    log("Replay tool and settlement events", JSON.stringify(history.filter((event) =>
      event.type.startsWith("call.") || event.type === "turn.settled")));
    assert.equal(refundCount(id), 1);
    log("PASS: one ledger row after replay");
  } else if (drill === "limit") {
    const parked = await pending;
    assert.equal(parked.status, "awaiting-input");
    log("Budget prompt", JSON.stringify(parked.interactions));
    assert.equal(parked.interactions[0]?.request.kind, "budget");
    const stopped = await (await session.send("stop")).result();
    log("Stop result", JSON.stringify(stopped));
    assert.equal(stopped.status, "cancelled");
    assert.equal(refundCount(id), 0);
    log("PASS: turn cancelled with zero refunds");
  } else {
    const result = await pending;
    log("Model interruption result", JSON.stringify(result));
    const history = await events(session);
    log("Stream end", JSON.stringify(history.slice(-10)));
    assert(providerInterrupted, "Ollama was never interrupted after a content chunk");
    assert.equal(result.status, "failed");
    assert.equal(result.error?.code, "MODEL_CALL_FAILED");
    assert.equal(result.sessionEnded, false);
    assert.equal(refundCount(id), 0);
    log("PASS: interruption observed with zero refunds");

    await stop(ollama);
    await startOllama();
    log("Ollama restarted", { pid: ollama.pid, sessionId: session.id });
    const warmStart = performance.now();
    const warm = spawn("ollama", ["run", model, "Reply with only READY. /no_think"], {
      env: { ...process.env, OLLAMA_HOST: `127.0.0.1:${port + 1}` },
      signal: AbortSignal.timeout(150_000),
      stdio: ["ignore", "inherit", "inherit"],
    });
    const [code] = await once(warm, "exit");
    assert.equal(code, 0, "Direct Ollama warmup failed");
    log("Direct warmup completed", { elapsedMs: Math.round(performance.now() - warmStart) });
    const afterRestart = await pendingDelivery.result({ signal: AbortSignal.timeout(15_000) });
    assert.equal(afterRestart.deliveryId, result.deliveryId);
    assert.equal(afterRestart.status, "failed");
    log("Original delivery after restart", { status: afterRestart.status, deliveryId: afterRestart.deliveryId });

    const probe = "Diagnostic only: reply with one short sentence confirming you can respond. Do not call any tools.";
    const { session: fresh } = await client.sessions.create();
    for (const [label, target] of [["fresh", fresh], ["interrupted", session]]) {
      const started = performance.now();
      const signal = AbortSignal.timeout(150_000);
      try {
        const delivery = await target.send(probe, { signal });
        const response = await delivery.result({ signal });
        assert.equal(response.sessionId, target.id);
        log("Control probe", JSON.stringify({
          label, sessionId: target.id, status: response.status, reply: response.reply,
          elapsedMs: Math.round(performance.now() - started),
        }));
      } catch (error) {
        if (!signal.aborted) throw error;
        log("Control probe", JSON.stringify({
          label, sessionId: target.id, status: "client-timeout", elapsedMs: Math.round(performance.now() - started),
        }));
        // Free the local runner before measuring the next session.
        await target.cancel({ signal: AbortSignal.timeout(15_000) });
      }
    }
    assert.equal(refundCount(id), 0);
  }
} finally {
  proxy?.closeAllConnections();
  proxy?.close();
  await stop(server);
  await stop(ollama);
  log("Retained local state", dir);
}
