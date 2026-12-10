import test from "node:test";
import assert from "node:assert/strict";
import { LATEST_SIGNALS_URL, loadSignals } from "../../src/data/load-signals.mjs";

test("loadSignals declara la procedencia de la última ejecución de la API", async () => {
  let receivedUrl;
  const fetchImpl = async (url) => {
    receivedUrl = url;
    return {
      ok: true,
      json: async () => ({ day: "2026-08-05", signals: [] })
    };
  };

  const result = await loadSignals(fetchImpl);

  assert.equal(receivedUrl, LATEST_SIGNALS_URL);
  assert.equal(LATEST_SIGNALS_URL, "/api/daily-signals?latest=true&limit=100&order=impact-desc");
  assert.equal(result.provenance.kind, "api");
  assert.equal(result.provenance.path, LATEST_SIGNALS_URL);
  assert.equal(result.provenance.generatedAt, "2026-08-05");
});

test("loadSignals traduce una respuesta HTTP fallida", async () => {
  const fetchImpl = async () => ({ ok: false, status: 404 });

  await assert.rejects(() => loadSignals(fetchImpl), /No se pudo cargar las señales de la API \(404\)/);
});

test("loadSignals conserva la fecha y la hora de generación cuando están disponibles", async () => {
  const result = await loadSignals(async () => ({
    ok: true,
    json: async () => ({ day: "2026-08-04", generatedAt: "2026-08-05T00:15:06Z", signals: [] })
  }));
  assert.equal(result.provenance.day, "2026-08-04");
  assert.equal(result.provenance.generatedAt, "2026-08-05T00:15:06Z");
});
