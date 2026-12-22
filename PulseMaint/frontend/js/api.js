/**
 * PulseMaint — REST API Client
 */

async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: options.body instanceof FormData ? {} : { "Content-Type": "application/json" },
    ...options,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const payload = await res.json();
      detail = payload.detail || detail;
    } catch {
      // Keep default status message
    }
    throw new Error(detail);
  }
  return res.json();
}

export const api = {
  health: () => request("/api/health"),
  overview: () => request("/api/overview"),

  listAssets: () => request("/api/assets"),
  createAsset: (body) => request("/api/assets", { method: "POST", body: JSON.stringify(body) }),
  deleteAsset: (machineId) => request(`/api/assets/${encodeURIComponent(machineId)}`, { method: "DELETE" }),

  telemetry: (machineId, points = 32) =>
    request(`/api/telemetry/${encodeURIComponent(machineId)}?points=${points}`),

  predict: (body) => request("/api/predict", { method: "POST", body: JSON.stringify(body) }),

  cleanBatchCsv: (file) => {
    const fd = new FormData();
    fd.append("file", file);
    return request("/api/batch/clean", { method: "POST", body: fd });
  },
  loadSampleBatch: () => request("/api/batch/load-sample", { method: "POST" }),
  predictBatch: (rows, saveRecords = false) =>
    request("/api/batch/predict", {
      method: "POST",
      body: JSON.stringify({ rows, save_records: saveRecords }),
    }),

  listAlerts: (status = "all") =>
    request(`/api/alerts?status=${encodeURIComponent(status)}`),
  createAlert: (body) => request("/api/alerts", { method: "POST", body: JSON.stringify(body) }),
  updateAlert: (id, body) =>
    request(`/api/alerts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteAlert: (id) =>
    request(`/api/alerts/${encodeURIComponent(id)}`, { method: "DELETE" }),

  history: (search = "", riskLevel = "all") =>
    request(`/api/history?search=${encodeURIComponent(search)}&risk_level=${encodeURIComponent(riskLevel)}`),
  clearHistory: () => request("/api/history", { method: "DELETE" }),

  modelMetrics: () => request("/api/model/metrics"),
  modelThreshold: (threshold, modelKey) =>
    request(
      `/api/model/threshold?threshold=${encodeURIComponent(threshold)}&model_key=${encodeURIComponent(modelKey || "")}`
    ),
};
