export const LATEST_SIGNALS_URL = "/api/daily-signals?latest=true&limit=100&order=impact-desc";

export async function loadSignals(fetchImpl = fetch, url = LATEST_SIGNALS_URL) {
  const response = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`No se pudo cargar las señales de la API (${response.status})`);
  }

  const payload = await response.json();
  return {
    payload,
    provenance: {
      kind: "api",
      path: url,
      day: payload.query?.date || payload.day || "Sin dato",
      generatedAt: payload.generatedAt || payload.query?.date || payload.day || "Sin dato"
    }
  };
}
