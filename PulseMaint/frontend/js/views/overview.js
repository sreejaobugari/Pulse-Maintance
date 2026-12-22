/**
 * PulseMaint — Overview View (Fleet Health & Telemetry)
 */

import { api } from "../api.js";
import { renderAreaChart, renderDonutChart } from "../charts.js";
import {
  escapeHtml,
  formatDateTime,
  formatDaysLeft,
  formatFailureDate,
  formatLiveCountdownString,
  riskBadge,
  riskClass,
  riskColor,
  updateLiveCountdowns,
} from "../utils.js";

let selectedMachine = "COMP-103";
let selectedChannel = "temperature";

const CHANNELS = {
  temperature: { label: "Temperature", short: "Temp", unit: "°C", color: "#dc5b32" },
  vibration: { label: "Vibration", short: "Vib", unit: " mm/s", color: "#0f6b7d" },
  pressure: { label: "Pressure", short: "Press", unit: " bar", color: "#7c5cbf" },
  voltage: { label: "Voltage", short: "Volt", unit: " V", color: "#d98916" },
  rpm: { label: "RPM", short: "RPM", unit: " RPM", color: "#169c6c" },
};

export async function renderOverview(container, { navigate, openPredictWithAsset }) {
  const data = await api.overview();
  const { kpis, assets, priority_queue, recent_predictions, risk_distribution } = data;

  if (!assets.some((a) => a.machine_id === selectedMachine) && assets.length) {
    selectedMachine = assets[0].machine_id;
  }

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Fleet Operations</div>
        <h1 id="overview-heading">Equipment Health Overview</h1>
        <p>Live AI failure risk scoring, historical sensor telemetry, and prioritized maintenance actions.</p>
      </div>
      <div class="row">
        <button class="btn" id="ov-refresh-btn">Refresh</button>
        <button class="btn btn-primary" id="ov-new-pred-btn">Run Failure Prediction →</button>
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-card tone-accent">
        <span class="kpi-label">Fleet Health Index</span>
        <span class="kpi-value">${kpis.fleet_health_index.toFixed(1)}%</span>
        <span class="kpi-sub">${kpis.total_assets} monitored industrial assets</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Recorded Predictions</span>
        <span class="kpi-value">${kpis.recorded_predictions}</span>
        <span class="kpi-sub">Stored in SQLite history</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Open Maintenance Alerts</span>
        <span class="kpi-value">${kpis.open_alerts}</span>
        <span class="kpi-sub">Pending review or repair</span>
      </div>
      <div class="kpi-card tone-crit">
        <span class="kpi-label">Critical Assets</span>
        <span class="kpi-value">${kpis.critical_assets}</span>
        <span class="kpi-sub">${kpis.high_or_critical} high/critical scans logged</span>
      </div>
    </div>

    <div class="grid-main-side">
      <div class="card">
        <div class="card-header">
          <div>
            <h2>Historical Sensor Telemetry</h2>
            <p class="muted" id="ov-telemetry-sub" style="margin:2px 0 0;">Loading series...</p>
          </div>
          <div class="row">
            <select id="ov-machine-select" style="width:auto;min-width:138px;">
              ${assets.map((a) => `<option value="${escapeHtml(a.machine_id)}" ${a.machine_id === selectedMachine ? "selected" : ""}>${escapeHtml(a.machine_id)}</option>`).join("")}
            </select>
            <div class="tab-group" id="ov-channel-tabs">
              ${Object.entries(CHANNELS)
                .map(
                  ([key, meta]) =>
                    `<button class="tab-btn ${key === selectedChannel ? "active" : ""}" data-channel="${key}">${meta.short}</button>`
                )
                .join("")}
            </div>
          </div>
        </div>
        <div id="ov-telemetry-chart"><div class="empty-state">Loading chart...</div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>Risk Distribution</h2>
          <span class="badge accent">Live SQLite</span>
        </div>
        ${renderDonutChart([
          { label: "Low", value: risk_distribution.Low, color: "#169c6c" },
          { label: "Moderate", value: risk_distribution.Moderate, color: "#d98916" },
          { label: "High", value: risk_distribution.High, color: "#dc5b32" },
          { label: "Critical", value: risk_distribution.Critical, color: "#cf2f46" },
        ])}
        <hr class="divider" />
        <div class="between" style="font-size:12.5px;">
          <span class="muted">Active model</span>
          <strong class="mono">${escapeHtml(data.active_model.name)}</strong>
        </div>
        <div class="between" style="font-size:12.5px;margin-top:6px;">
          <span class="muted">Held-out ROC AUC</span>
          <strong class="mono">${(data.active_model.roc_auc * 100).toFixed(1)}%</strong>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>Monitored Fleet Assets</span>
      <button class="btn btn-sm" id="ov-manage-assets-btn">Manage registry →</button>
    </div>
    <div class="grid-3">
      ${assets
        .map((a) => {
          const p = a.prediction;
          const barColor = riskColor(p.risk_score);
          const cls = riskClass(p.risk_level);
          return `
            <div class="asset-card">
              <div class="between">
                <div>
                  <div class="asset-id">${escapeHtml(a.machine_id)}</div>
                  <div class="asset-name">${escapeHtml(a.name)}</div>
                </div>
                ${riskBadge(p.risk_level)}
              </div>
              <div class="asset-metrics">
                <div><span>Temp</span><strong>${Number(a.temperature).toFixed(1)}°C</strong></div>
                <div><span>Vib</span><strong>${Number(a.vibration).toFixed(1)} mm/s</strong></div>
                <div><span>RPM</span><strong>${Number(a.rpm).toFixed(0)}</strong></div>
              </div>
              <div class="countdown-strip ${cls}">
                <span>Est. failure countdown</span>
                <strong data-cd-target="${escapeHtml(p.estimated_failure_date)}" data-cd-mode="inline">${escapeHtml(formatLiveCountdownString(p.estimated_failure_date))}</strong>
              </div>
              <div>
                <div class="between" style="font-size:12px;margin-bottom:5px;">
                  <span class="muted">Failure probability</span>
                  <strong class="mono" style="color:${barColor};">${p.risk_score.toFixed(1)}%</strong>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width:${p.risk_score}%;background:${barColor};"></div>
                </div>
              </div>
              <div class="between">
                <span class="muted" style="font-size:11.5px;">~${Number(p.estimated_rul_days ?? (p.estimated_rul_hours / 24)).toFixed(1)} days · ${escapeHtml(formatFailureDate(p.estimated_failure_date))}</span>
                <button class="btn btn-sm" data-analyze-id="${escapeHtml(a.machine_id)}">Analyze</button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h2>Maintenance Priority Queue</h2>
          <button class="btn btn-sm" id="ov-alerts-btn">Open alerts →</button>
        </div>
        ${priority_queue
          .slice(0, 5)
          .map(
            (a) => `
            <div class="list-row">
              <div>
                <div class="mono" style="font-weight:700;">${escapeHtml(a.machine_id)} <span class="muted" style="font-family:var(--font-sans);font-weight:400;">· ${escapeHtml(a.prediction.failure_mode)}</span></div>
                <div class="muted" style="font-size:11.5px;">Countdown: <strong>${escapeHtml(formatDaysLeft(a.prediction.estimated_rul_hours))}</strong> · Est. fail ${escapeHtml(formatFailureDate(a.prediction.estimated_failure_date))}</div>
              </div>
              ${riskBadge(a.prediction.risk_level, a.prediction.risk_score)}
            </div>
          `
          )
          .join("")}
      </div>

      <div class="card">
        <div class="card-header">
          <h2>Recent Predictions</h2>
          <button class="btn btn-sm" id="ov-history-btn">Full history →</button>
        </div>
        ${
          recent_predictions.length
            ? recent_predictions
                .map(
                  (r) => `
                  <div class="list-row">
                    <div>
                      <div class="mono" style="font-weight:600;">${escapeHtml(r.machine_id)}</div>
                      <div class="muted" style="font-size:11.5px;">${formatDateTime(r.created_at)} · ${escapeHtml(r.failure_mode)}</div>
                    </div>
                    ${riskBadge(r.risk_level, r.risk_score)}
                  </div>
                `
                )
                .join("")
            : `<div class="empty-state">No saved predictions yet.</div>`
        }
      </div>
    </div>
  `;

  async function loadTelemetryChart() {
    const chartEl = container.querySelector("#ov-telemetry-chart");
    const subEl = container.querySelector("#ov-telemetry-sub");
    if (!chartEl || !selectedMachine) return;
    try {
      const t = await api.telemetry(selectedMachine, 32);
      const ch = CHANNELS[selectedChannel];
      const vals = t.series.map((row) => row[selectedChannel]);
      const labels = t.series.map((row) => {
        if (!row.timestamp.includes("T")) return row.timestamp;
        const d = new Date(row.timestamp);
        return Number.isNaN(d.getTime()) ? row.timestamp : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:00`;
      });
      subEl.textContent = `${ch.label} trend for ${selectedMachine} · ${t.source === "historical_dataset" ? "Historical dataset (last 32 samples)" : "Asset baseline telemetry"}`;
      chartEl.innerHTML = renderAreaChart({
        values: vals,
        labels,
        color: ch.color,
        unit: ch.unit,
        height: 215,
      });
    } catch (err) {
      chartEl.innerHTML = `<div class="empty-state">Could not load telemetry: ${escapeHtml(err.message)}</div>`;
    }
  }

  container.querySelector("#ov-refresh-btn").onclick = () => renderOverview(container, { navigate, openPredictWithAsset });
  container.querySelector("#ov-new-pred-btn").onclick = () => navigate("predict");
  container.querySelector("#ov-manage-assets-btn").onclick = () => navigate("assets");
  container.querySelector("#ov-alerts-btn").onclick = () => navigate("alerts");
  container.querySelector("#ov-history-btn").onclick = () => navigate("history");

  container.querySelector("#ov-machine-select").onchange = (e) => {
    selectedMachine = e.target.value;
    loadTelemetryChart();
  };

  container.querySelectorAll("[data-channel]").forEach((btn) => {
    btn.onclick = () => {
      selectedChannel = btn.dataset.channel;
      container.querySelectorAll("[data-channel]").forEach((b) => b.classList.toggle("active", b === btn));
      loadTelemetryChart();
    };
  });

  container.querySelectorAll("[data-analyze-id]").forEach((btn) => {
    btn.onclick = () => {
      const target = assets.find((a) => a.machine_id === btn.dataset.analyzeId);
      if (target) openPredictWithAsset(target);
    };
  });

  loadTelemetryChart();
  updateLiveCountdowns();
}
