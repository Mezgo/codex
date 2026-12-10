const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
const { handleDailySignalsRequest } = require("../../api/daily-signals");
const fixture = require("../../data/fixtures/daily-signals/2026-08-04.json");

const url = process.env.AI_RADAR_TEST_SUPABASE_URL;
const key = process.env.AI_RADAR_TEST_SUPABASE_KEY;
if (!url || !key || !["127.0.0.1", "localhost", "::1"].includes(new URL(url).hostname)) {
  throw new Error("These tests require an explicitly configured local test Supabase");
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const nonce = randomUUID();

function makePayload(prompt, id) {
  const payload = structuredClone(fixture);
  payload.query.prompt = `${prompt} ${nonce}`;
  payload.signals = [{ ...payload.signals[0], id, corroboratingSources: [{
    name: "Fuente de prueba", url: "https://example.com/test-source", type: "primary"
  }] }];
  payload.signals[0].source.url = `https://example.com/${id}`;
  return payload;
}

async function post(body) {
  const res = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
  await handleDailySignalsRequest(
    { method: "POST", headers: { authorization: "Bearer isolated-test" }, body }, res,
    { env: { AI_RADAR_API_TOKEN: "isolated-test" }, supabaseClient: db }
  );
  return res;
}

async function snapshot() {
  const result = {};
  for (const table of ["daily_runs", "signals", "signal_sources"]) {
    const { data, error } = await db.from(table).select("*").order("id");
    assert.equal(error, null);
    result[table] = data.filter((row) =>
      table === "daily_runs" ? row.prompt.includes(nonce) :
        table === "signals" ? row.id.includes(nonce) : row.signal_id.includes(nonce)
    );
  }
  return result;
}

test("los conflictos y las escrituras simultáneas son atómicos", async (t) => {
  const first = makePayload("atomic base", `base-${nonce}`);
  const seed = await post(first);
  assert.equal(seed.statusCode, 200);

  await t.test("un reintento de ejecución conserva todos los registros", async () => {
    const before = await snapshot();
    const duplicate = makePayload("atomic base", `run-duplicate-${nonce}`);
    const result = await post(duplicate);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.executionAlreadyExists, true);
    assert.deepEqual(await snapshot(), before);
  });

  await t.test("un identificador repetido no impide guardar otra señal", async () => {
    const before = await snapshot();
    const duplicate = makePayload("atomic signal conflict", `new-${nonce}`);
    duplicate.signals.push({ ...first.signals[0], title: "No debe reemplazar la señal original" });
    const result = await post(duplicate);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.signalsInserted, 1);
    assert.equal(result.body.signalsSkipped, 1);
    const after = await snapshot();
    assert.deepEqual(after.signals.find((row) => row.id === first.signals[0].id), before.signals.find((row) => row.id === first.signals[0].id));
    assert.deepEqual(after.signal_sources.filter((row) => row.signal_id === first.signals[0].id), before.signal_sources.filter((row) => row.signal_id === first.signals[0].id));
    assert.equal(after.daily_runs.length, before.daily_runs.length + 1);
  });

  await t.test("una URL primaria repetida con otro identificador se omite", async () => {
    const before = await snapshot();
    const duplicate = makePayload("atomic url conflict", `url-${nonce}`);
    duplicate.signals[0].source.url = first.signals[0].source.url;
    const result = await post(duplicate);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.signalsSkipped, 1);
    assert.equal(result.body.runId, null);
    assert.deepEqual(await snapshot(), before);
  });

  await t.test("una fuente corroborante duplicada revierte el lote completo", async () => {
    const before = await snapshot();
    const duplicate = makePayload("atomic source conflict", `source-${nonce}`);
    duplicate.signals[0].corroboratingSources.push(duplicate.signals[0].corroboratingSources[0]);
    const result = await post(duplicate);
    assert.equal(result.statusCode, 409);
    assert.deepEqual(await snapshot(), before);
  });

  await t.test("dos solicitudes simultáneas con la misma URL primaria solo guardan una", async () => {
    const a = makePayload("atomic concurrent url a", `url-a-${nonce}`);
    const b = makePayload("atomic concurrent url b", `url-b-${nonce}`);
    b.signals[0].source.url = a.signals[0].source.url;
    const before = await snapshot();
    const results = await Promise.all([post(a), post(b)]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 200]);
    assert.equal(results.reduce((n, r) => n + r.body.signalsSkipped, 0), 1);
    const after = await snapshot();
    assert.equal(after.daily_runs.length, before.daily_runs.length + 1);
    assert.equal(after.signals.length, before.signals.length + 1);
    assert.equal(after.signal_sources.length, before.signal_sources.length + 1);
  });

  await t.test("dos solicitudes simultáneas con la misma señal solo guardan una ejecución", async () => {
    const a = makePayload("atomic concurrent a", `concurrent-${nonce}`);
    const b = makePayload("atomic concurrent b", `concurrent-${nonce}`);
    const before = await snapshot();
    const results = await Promise.all([post(a), post(b)]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 200]);
    assert.equal(results.reduce((n, r) => n + r.body.signalsSkipped, 0), 1);
    const after = await snapshot();
    assert.equal(after.daily_runs.length, before.daily_runs.length + 1);
    assert.equal(after.signals.length, before.signals.length + 1);
    assert.equal(after.signal_sources.length, before.signal_sources.length + 1);
  });

  await t.test("lotes simultáneos con IDs cruzados no dejan escrituras parciales", async () => {
    const a = makePayload("atomic crossed a", `cross-a-${nonce}`);
    const b = makePayload("atomic crossed b", `cross-b-${nonce}`);
    a.signals.push(makePayload("unused", `cross-b-${nonce}`).signals[0]);
    b.signals.push(makePayload("unused", `cross-a-${nonce}`).signals[0]);
    b.signals.forEach((signal) => { signal.source.url += "-other"; });
    const before = await snapshot();
    const results = await Promise.all([post(a), post(b)]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 200]);
    assert.equal(results.reduce((n, r) => n + r.body.signalsSkipped, 0), 2);
    const after = await snapshot();
    assert.equal(after.daily_runs.length, before.daily_runs.length + 1);
    assert.equal(after.signals.length, before.signals.length + 2);
    assert.equal(after.signal_sources.length, before.signal_sources.length + 2);
  });

  await t.test("dos solicitudes simultáneas con la misma ejecución solo guardan una", async () => {
    const a = makePayload("atomic concurrent run", `run-a-${nonce}`);
    const b = makePayload("atomic concurrent run", `run-b-${nonce}`);
    const before = await snapshot();
    const results = await Promise.all([post(a), post(b)]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 200]);
    assert.equal(results.filter((r) => r.body.executionAlreadyExists).length, 1);
    const after = await snapshot();
    assert.equal(after.daily_runs.length, before.daily_runs.length + 1);
    assert.equal(after.signals.length, before.signals.length + 1);
    assert.equal(after.signal_sources.length, before.signal_sources.length + 1);
  });
});
