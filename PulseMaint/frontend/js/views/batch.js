/**
 * PulseMaint — Batch CSV Data Cleaning & Prediction Pipeline View
 */

import { api } from "../api.js";
import { escapeHtml, exportToCsv, formatDaysLeft, riskBadge, showToast } from "../utils.js";

let cleanState = null;
let batchResults = [];

export async function renderBatch(container, { onStateChange } = {}) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Data Pipeline</div>
        <h1 id="batch-heading">Batch Sensor Analysis</h1>
        <p>Upload raw CSV readings, run server-side data quality validation, and score valid machines with the ML model.</p>
      </div>
      <div class="row">
        <a class="btn btn-sm" href="/api/sample-csv" download>Download Sample CSV</a>
        <button class="btn btn-primary btn-sm" id="batch-load-sample">Load Built-in Sample</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <h2>1. Upload Raw CSV &amp; Clean</h2>
        <span class="mono muted">machine_id, temperature, vibration, pressure, voltage, rpm</span>
      </div>
      <div class="row" style="align-items:stretch;">
        <div style="flex:1;min-width:240px;">
          <input type="file" id="batch-file-input" accept=".csv,text/csv" />
        </div>
        <button class="btn btn-primary" id="batch-clean-btn">Validate &amp; Clean CSV</button>
      </div>
      <div id="batch-raw-preview" style="margin-top:14px;"></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h2>2. Data Quality Report</h2>
        </div>
        <div id="batch-quality-body" class="empty-state">
          Upload a CSV or click <strong>Load Built-in Sample</strong> to inspect missing, invalid, and duplicate rows.
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>3. Run Batch Predictions</h2>
          <label style="display:inline-flex;align-items:center;gap:6px;margin:0;font-weight:500;cursor:pointer;">
            <input type="checkbox" id="batch-save-check" style="width:auto;" /> Save to history
          </label>
        </div>
        <div class="row" style="margin-bottom:14px;">
          <button class="btn btn-primary" id="batch-predict-btn" disabled>Score Valid Rows</button>
          <button class="btn" id="batch-export-btn" disabled>Export Results CSV</button>
        </div>
        <div id="batch-results-body" class="empty-state">
          Clean a dataset first to unlock ML batch scoring.
        </div>
      </div>
    </div>
  `;

  function displayCleaned(data) {
    cleanState = data;
    batchResults = [];
    const { raw_preview, quality, issues, cleaned_rows } = data;

    container.querySelector("#batch-raw-preview").innerHTML = raw_preview.length
      ? `
        <div class="muted" style="margin-bottom:6px;">Preview of first ${raw_preview.length} raw rows (${quality.raw_count} total parsed):</div>
        <div class="table-wrap">
          <table>
            <thead><tr>${Object.keys(raw_preview[0]).map((k) => `<th>${escapeHtml(k)}</th>`).join("")}</tr></thead>
            <tbody>
              ${raw_preview.map((r) => `<tr>${Object.values(r).map((v) => `<td class="mono">${escapeHtml(v || "—")}</td>`).join("")}</tr>`).join("")}
            </tbody>
          </table>
        </div>
      `
      : "";

    const issuesHtml = issues.length
      ? `
        <h3 style="margin-top:14px;">Flagged Row Issues</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Row</th><th>Machine</th><th>Issue</th></tr></thead>
            <tbody>
              ${issues.map((i) => `<tr><td class="mono">#${i.row}</td><td class="mono">${escapeHtml(i.machine_id || "—")}</td><td>${escapeHtml(i.reason)}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      `
      : `<div class="callout">All rows passed validation with zero anomalies.</div>`;

    container.querySelector("#batch-quality-body").className = "";
    container.querySelector("#batch-quality-body").innerHTML = `
      <div class="grid-4" style="grid-template-columns:repeat(2,1fr);margin-bottom:10px;">
        <div class="mini-stat"><span>Raw Rows</span><strong>${quality.raw_count}</strong></div>
        <div class="mini-stat"><span>Valid Unique</span><strong style="color:var(--low-fg);">${quality.valid_count} (${quality.pass_rate}%)</strong></div>
        <div class="mini-stat"><span>Invalid Dropped</span><strong style="color:var(--crit-fg);">${quality.invalid_count}</strong></div>
        <div class="mini-stat"><span>Duplicates Dropped</span><strong style="color:var(--mod-fg);">${quality.duplicate_count}</strong></div>
      </div>
      ${issuesHtml}
    `;

    container.querySelector("#batch-predict-btn").disabled = cleaned_rows.length === 0;
    container.querySelector("#batch-export-btn").disabled = true;
    container.querySelector("#batch-results-body").className = "empty-state";
    container.querySelector("#batch-results-body").innerHTML =
      cleaned_rows.length
        ? `Ready to score <strong>${cleaned_rows.length}</strong> validated rows.`
        : "No valid rows available to score.";
  }

  container.querySelector("#batch-load-sample").onclick = async () => {
    try {
      const data = await api.loadSampleBatch();
      displayCleaned(data);
      showToast("Loaded sample CSV with healthy, critical, duplicate & invalid rows.", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  container.querySelector("#batch-clean-btn").onclick = async () => {
    const fileInput = container.querySelector("#batch-file-input");
    const file = fileInput.files?.[0];
    if (!file) {
      showToast("Select a .csv file first, or click Load Built-in Sample.", "error");
      return;
    }
    try {
      const data = await api.cleanBatchCsv(file);
      displayCleaned(data);
      showToast(`Validated ${data.quality.valid_count} unique rows.`, "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  container.querySelector("#batch-predict-btn").onclick = async () => {
    if (!cleanState?.cleaned_rows?.length) return;
    const saveRecords = container.querySelector("#batch-save-check").checked;
    try {
      const res = await api.predictBatch(cleanState.cleaned_rows, saveRecords);
      batchResults = res.results;
      const s = res.summary;
      container.querySelector("#batch-export-btn").disabled = false;
      container.querySelector("#batch-results-body").className = "";
      container.querySelector("#batch-results-body").innerHTML = `
        <div class="row" style="margin-bottom:12px;">
          <span class="badge neutral">${s.total} scored</span>
          <span class="badge low">Low: ${s.Low}</span>
          <span class="badge moderate">Mod: ${s.Moderate}</span>
          <span class="badge high">High: ${s.High}</span>
          <span class="badge critical">Crit: ${s.Critical}</span>
        </div>
        <div class="table-wrap" style="max-height:320px;overflow:auto;">
          <table>
            <thead><tr><th>Machine</th><th>Risk</th><th>Failure Mode</th><th>Countdown (Days)</th></tr></thead>
            <tbody>
              ${batchResults
                .map(
                  (r) => `
                  <tr>
                    <td class="mono" style="font-weight:600;">${escapeHtml(r.machine_id)}</td>
                    <td>${riskBadge(r.risk_level, r.risk_score)}</td>
                    <td>${escapeHtml(r.failure_mode)}</td>
                    <td class="mono">${escapeHtml(formatDaysLeft(r.estimated_rul_hours))}</td>
                  </tr>
                `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
      showToast(
        saveRecords
          ? `Scored ${s.total} rows and saved to SQLite history.`
          : `Scored ${s.total} rows successfully.`,
        "success"
      );
      if (saveRecords && onStateChange) onStateChange();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  container.querySelector("#batch-export-btn").onclick = () => {
    exportToCsv("pulsemaint_batch_predictions.csv", batchResults);
  };

  if (cleanState) {
    displayCleaned(cleanState);
  }
}
