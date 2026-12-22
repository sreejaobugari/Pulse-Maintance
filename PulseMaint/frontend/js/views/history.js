/**
 * PulseMaint — Prediction History Ledger View
 */

import { api } from "../api.js";
import { renderAreaChart } from "../charts.js";
import { escapeHtml, exportToCsv, formatDateTime, formatDaysLeft, formatFailureDate, riskBadge, showToast } from "../utils.js";

let searchQuery = "";
let riskFilter = "all";

export async function renderHistory(container, { onStateChange } = {}) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Audit Ledger</div>
        <h1 id="history-heading">Prediction History</h1>
        <p>Search, inspect, trend, and export every equipment failure scan stored in SQLite.</p>
      </div>
      <div class="row">
        <button class="btn" id="hist-export-btn">Export CSV</button>
        <button class="btn btn-danger" id="hist-clear-btn">Clear History</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <h2>Failure Risk Trajectory</h2>
        <div class="row">
          <input id="hist-search" type="search" placeholder="Search machine or failure mode…" value="${escapeHtml(searchQuery)}" style="width:230px;" />
          <select id="hist-risk-filter" style="width:155px;">
            <option value="all" ${riskFilter === "all" ? "selected" : ""}>All risk tiers</option>
            <option value="Low" ${riskFilter === "Low" ? "selected" : ""}>Low</option>
            <option value="Moderate" ${riskFilter === "Moderate" ? "selected" : ""}>Moderate</option>
            <option value="High" ${riskFilter === "High" ? "selected" : ""}>High</option>
            <option value="Critical" ${riskFilter === "Critical" ? "selected" : ""}>Critical</option>
          </select>
        </div>
      </div>
      <div id="hist-chart"></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>Saved Scans</h2>
        <span class="muted" id="hist-count">Loading…</span>
      </div>
      <div id="hist-table"></div>
    </div>
  `;

  let currentRows = [];

  async function refreshTable() {
    const rows = await api.history(searchQuery, riskFilter);
    currentRows = rows;
    container.querySelector("#hist-count").textContent = `${rows.length} record${rows.length === 1 ? "" : "s"}`;

    const chronological = rows.slice(0, 30).reverse();
    container.querySelector("#hist-chart").innerHTML = renderAreaChart({
      values: chronological.map((r) => r.risk_score),
      labels: chronological.map((r) => r.machine_id),
      color: "#0f6b7d",
      unit: "%",
      height: 195,
      minVal: 0,
      maxVal: 100,
    });

    container.querySelector("#hist-table").innerHTML = rows.length
      ? `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Machine</th>
              <th>Temp</th>
              <th>Vibration</th>
              <th>Pressure</th>
              <th>Voltage / RPM</th>
              <th>Risk</th>
              <th>Failure Mode</th>
              <th>Days to Fail</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
                <tr>
                  <td style="white-space:nowrap;font-size:12px;">${formatDateTime(r.created_at)}</td>
                  <td class="mono" style="font-weight:700;">${escapeHtml(r.machine_id)}</td>
                  <td class="mono">${Number(r.temperature).toFixed(1)}°C</td>
                  <td class="mono">${Number(r.vibration).toFixed(1)}</td>
                  <td class="mono">${Number(r.pressure).toFixed(1)}</td>
                  <td class="mono">${Number(r.voltage).toFixed(0)}V / ${Number(r.rpm).toFixed(0)}</td>
                  <td>${riskBadge(r.risk_level, r.risk_score)}</td>
                  <td>${escapeHtml(r.failure_mode)}</td>
                  <td class="mono" style="white-space:nowrap;">
                    <strong>~${Number(r.estimated_rul_days ?? (r.estimated_rul_hours / 24)).toFixed(1)}d</strong>
                    <div class="muted" style="font-size:10.5px;">${escapeHtml(formatFailureDate(r.estimated_failure_date))}</div>
                  </td>
                </tr>
              `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `
      : `<div class="empty-state">No saved predictions match your current filters.</div>`;
  }

  let debounceTimer;
  container.querySelector("#hist-search").oninput = (e) => {
    searchQuery = e.target.value;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(refreshTable, 180);
  };

  container.querySelector("#hist-risk-filter").onchange = (e) => {
    riskFilter = e.target.value;
    refreshTable();
  };

  container.querySelector("#hist-export-btn").onclick = () => {
    exportToCsv("pulsemaint_prediction_history.csv", currentRows);
  };

  container.querySelector("#hist-clear-btn").onclick = async () => {
    if (!confirm("Delete all saved prediction records from SQLite? Alerts will remain.")) return;
    try {
      const res = await api.clearHistory();
      showToast(`Deleted ${res.deleted_count} prediction records.`, "success");
      if (onStateChange) onStateChange();
      refreshTable();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  await refreshTable();
}
