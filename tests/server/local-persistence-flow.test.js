const { test } = require("node:test");
const assert = require("node:assert/strict");
const { handleDailySignalsRequest } = require("../../api/daily-signals");
const fixture = require("../../data/fixtures/daily-signals/2026-08-04.json");

function response() {
  return {
    setHeader() {},
    end(body) { this.body = JSON.parse(body); }
  };
}

function memoryDatabase() {
  let run;
  const signals = new Map();
  return {
    async rpc(name, params) {
      assert.equal(name, "insert_daily_signals_atomic");
      run = { id: "run-test", ...params.p_run };
      for (const item of params.p_signals) {
        signals.set(item.row.id, { ...item.row, run_id: run.id });
      }
      return { data: { runId: run.id, signalsInserted: params.p_signals.length, signalsSkipped: 0, signalsUpdated: 0, sourcesInserted: 0, executionAlreadyExists: false }, error: null };
    },
    from(table) {
      if (table === "daily_runs") return {
        upsert(row) {
          run = { id: "run-test", ...row };
          return { select: () => ({ single: async () => ({ data: run, error: null }) }) };
        },
        select() { return this; },
        order() { return this; },
        limit() { return this; },
        async maybeSingle() { return { data: run, error: null }; }
      };
      if (table === "signals") return {
        select() { return this; },
        eq(column, value) {
          if (column === "id") return { maybeSingle: async () => ({ data: signals.get(value) || null, error: null }) };
          return Promise.resolve({ data: [...signals.values()].filter((row) => row.run_id === value), error: null });
        },
        async upsert(row) { signals.set(row.id, row); return { error: null }; }
      };
      if (table === "signal_sources") return {
        delete: () => ({ eq: async () => ({ error: null }) }),
        insert: async () => ({ error: null })
      };
      throw new Error(`Unexpected table: ${table}`);
    }
  };
}

test("guardar y consultar la última ejecución usa la API y un repositorio aislado", async () => {
  const database = memoryDatabase();
  const env = { AI_RADAR_API_TOKEN: "test-token" };
  const payload = { ...fixture, signals: [fixture.signals[0]] };
  const write = response();
  await handleDailySignalsRequest(
    { method: "POST", headers: { authorization: "Bearer test-token" }, body: payload },
    write,
    { env, supabaseClient: database }
  );
  assert.equal(write.statusCode, 200);
  assert.equal(write.body.signalsInserted, 1);

  const read = response();
  await handleDailySignalsRequest(
    { method: "GET", headers: {}, url: "/api/daily-signals?latest=true" },
    read,
    { env, supabaseClient: database }
  );
  assert.equal(read.statusCode, 200);
  assert.equal(read.body.day, payload.query.date);
  assert.equal(read.body.generatedAt, payload.generatedAt);
  assert.equal(read.body.signals[0].id, payload.signals[0].id);
  assert.equal(Object.hasOwn(read.body.query, "prompt"), false);
});
