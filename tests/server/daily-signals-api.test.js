const test = require("node:test");
const assert = require("node:assert/strict");

const {
  handleDailySignalsRequest,
  isAuthorized
} = require("../../api/daily-signals");

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    }
  };
}

const validPayload = {
  schemaVersion: "1.0.0",
  kind: "ai-radar.daily-signals",
  generatedAt: "2026-08-26T15:00:00Z",
  query: {
    date: "2026-08-26",
    prompt: "Noticias de hoy",
    language: "es",
    topics: ["agents"]
  },
  signals: [
    {
      id: "2026-08-26-openai-news",
      title: "OpenAI publica una actualizacion",
      source: {
        name: "OpenAI News",
        url: "https://openai.com/news/example",
        publishedAt: "2026-08-26"
      },
      evidence: "Comunicado oficial.",
      impact: {
        level: "high",
        summary: "Afecta builders que usan APIs."
      },
      action: "Revisar cambios de producto.",
      status: "monitor",
      tags: ["api"]
    }
  ]
};

test("requires bearer authorization for writes", () => {
  assert.equal(
    isAuthorized({ headers: {} }, { AI_RADAR_API_TOKEN: "secret" }),
    false
  );
});

test("rejects missing authorization", async () => {
  const res = createResponse();

  await handleDailySignalsRequest(
    { method: "POST", headers: {}, body: validPayload },
    res,
    { env: { AI_RADAR_API_TOKEN: "secret" }, repository: {} }
  );

  assert.equal(res.statusCode, 401);
});

test("rejects invalid payloads before repository writes", async () => {
  const res = createResponse();
  let called = false;

  await handleDailySignalsRequest(
    {
      method: "POST",
      headers: { authorization: "Bearer secret" },
      body: { signals: [] }
    },
    res,
    {
      env: { AI_RADAR_API_TOKEN: "secret" },
      repository: {
        saveDailySignals: async () => {
          called = true;
        }
      }
    }
  );

  assert.equal(res.statusCode, 400);
  assert.equal(called, false);
});

test("posts daily signals through the injected repository", async () => {
  const res = createResponse();

  await handleDailySignalsRequest(
    {
      method: "POST",
      headers: { authorization: "Bearer secret" },
      body: validPayload
    },
    res,
    {
      env: { AI_RADAR_API_TOKEN: "secret" },
      repository: {
        saveDailySignals: async (payload) => {
          assert.equal(payload.query.date, "2026-08-26");
          return {
            runId: "run-1",
            signalsInserted: 1,
            signalsUpdated: 0,
            sourcesInserted: 0
          };
        }
      }
    }
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), {
    runId: "run-1",
    signalsInserted: 1,
    signalsUpdated: 0,
    sourcesInserted: 0
  });
});

test("gets daily signals through the injected repository", async () => {
  const res = createResponse();

  await handleDailySignalsRequest(
    {
      method: "GET",
      headers: { authorization: "Bearer secret" },
      url: "/api/daily-signals?day=2026-08-26&limit=1&order=impact-desc"
    },
    res,
    {
      env: { AI_RADAR_API_TOKEN: "secret" },
      repository: {
        queryDailySignals: async (params) => {
          assert.deepEqual(params, {
            day: "2026-08-26",
            limit: "1",
            order: "impact-desc"
          });
          return {
            day: "2026-08-26",
            order: "impact-desc",
            limit: 1,
            count: 0,
            signals: []
          };
        }
      }
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).day, "2026-08-26");
});

test("gets the latest daily signals without exposing the bearer token", async () => {
  const res = createResponse();

  await handleDailySignalsRequest(
    {
      method: "GET",
      headers: {},
      url: "/api/daily-signals?latest=true&limit=1&order=impact-desc"
    },
    res,
    {
      env: { AI_RADAR_API_TOKEN: "secret" },
      repository: {
        queryLatestDailySignals: async (params) => {
          assert.deepEqual(params, {
            limit: "1",
            order: "impact-desc"
          });
          return {
            day: "2026-08-26",
            order: "impact-desc",
            limit: 1,
            count: 1,
            signals: validPayload.signals
          };
        }
      }
    }
  );

  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).count, 1);
});

test("public latest response does not expose the original query prompt", async () => {
  const res = createResponse();
  await handleDailySignalsRequest(
    { method: "GET", headers: {}, url: "/api/daily-signals?latest=true" },
    res,
    { repository: { queryLatestDailySignals: async () => ({
      day: "2026-08-26", query: { date: "2026-08-26", prompt: "private prompt", language: "es", topics: ["agents"] }, signals: []
    }) } }
  );
  const body = JSON.parse(res.body);
  assert.equal(body.query.date, "2026-08-26");
  assert.equal(Object.hasOwn(body.query, "prompt"), false);
});

test("public latest errors do not expose internal details", async () => {
  const res = createResponse();
  await handleDailySignalsRequest(
    { method: "GET", headers: {}, url: "/api/daily-signals?latest=true" },
    res,
    { repository: { queryLatestDailySignals: async () => { throw new Error("internal secret details"); } } }
  );
  assert.equal(res.statusCode, 500);
  assert.deepEqual(JSON.parse(res.body), { error: "Unable to load daily signals" });
});

test("public latest failures emit a safe diagnostic without error messages or credentials", async () => {
  const res = createResponse();
  const logs = [];
  const error = new Error("sensitive token or database response");
  error.code = "ECONNREFUSED";
  await handleDailySignalsRequest(
    { method: "GET", headers: {}, url: "/api/daily-signals?latest=true" },
    res,
    {
      repository: { queryLatestDailySignals: async () => { throw error; } },
      logger: { error: (entry) => logs.push(entry) }
    }
  );
  assert.equal(res.statusCode, 500);
  assert.deepEqual(logs, [{ event: "daily_signals_latest_failed", category: "connection_refused", stage: "unknown" }]);
  assert.equal(JSON.stringify(logs).includes("sensitive"), false);
});

test("latest read identifies the failed database step without exposing its message", async () => {
  const res = createResponse();
  const logs = [];
  const query = {
    select() { return this; },
    order() { return this; },
    limit() { return this; },
    async maybeSingle() { return { data: null, error: { message: "secret details", code: "42501" } }; }
  };
  await handleDailySignalsRequest(
    { method: "GET", headers: {}, url: "/api/daily-signals?latest=true" },
    res,
    { supabaseClient: { from: () => query }, logger: { error: (entry) => logs.push(entry) } }
  );
  assert.equal(res.statusCode, 500);
  assert.deepEqual(logs, [{ event: "daily_signals_latest_failed", category: "database_permission", stage: "find_latest_run" }]);
  assert.equal(JSON.stringify(logs).includes("secret details"), false);
});
