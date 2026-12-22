/**
 * PulseMaint — Failure Prediction Workbench View
 */

import { api } from "../api.js";
import { renderRiskGauge } from "../charts.js";
import {
  computeCountdownParts,
  escapeHtml,
  formatFailureDate,
  riskClass,
  showToast,
  updateLiveCountdowns,
} from "../utils.js";

const PRESETS = {
  healthy: { machine_id: "MOTOR-101", temperature: 56.5, vibration: 1.9, pressure: 5.2, voltage: 230.0, rpm: 1460 },
  moderate: { machine_id: "PUMP-102", temperature: 76.0, vibration: 5.1, pressure: 6.1, voltage: 221.0, rpm: 1555 },
  critical: { machine_id: "COMP-103", temperature: 103.5, vibration: 11.2, pressure: 7.7, voltage: 251.0, rpm: 1750 },
};

const SENSOR_META = [
  { key: "temperature", label: "Temperature (°C)", min: 25, max: 140, step: 0.5, nominal: "60°C nom." },
  { key: "vibration", label: "Vibration (mm/s)", min: 0.2, max: 20, step: 0.1, nominal: "2.2 mm/s nom." },
  { key: "pressure", label: "Pressure (bar)", min: 1.0, max: 12.0, step: 0.1, nominal: "5.3 bar nom." },
  { key: "voltage", label: "Voltage (V)", min: 175, max: 280, step: 0.5, nominal: "230 V nom." },
  { key: "rpm", label: "Rotational Speed (RPM)", min: 850, max: 2200, step: 5, nominal: "1480 RPM nom." },
];

let lastSavedResult = null;
let lastAnyResult = null;

export async function renderPredict(container, { prefillAsset = null, onStateChange } = {}) {
  const assets = await api.listAssets();
  const initial = prefillAsset
    ? {
        machine_id: prefillAsset.machine_id,
        temperature: prefillAsset.temperature,
        vibration: prefillAsset.vibration,
        pressure: prefillAsset.pressure,
        voltage: prefillAsset.voltage,
        rpm: prefillAsset.rpm,
      }
    : PRESETS.healthy;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">AI Diagnostics</div>
        <h1 id="predict-heading">Failure Prediction Workbench</h1>
        <p>Submit live sensor readings to the trained scikit-learn model for risk scoring, failure mode diagnosis, and explainability.</p>
      </div>
      <div class="row">
        <button class="btn btn-sm" id="preset-healthy">Healthy Preset</button>
        <button class="btn btn-sm" id="preset-moderate">Moderate Preset</button>
        <button class="btn btn-sm" id="preset-critical">Critical Preset</button>
      </div>
    </div>

    <div class="grid-predict">
      <div class="card">
        <div class="card-header">
          <h2>Sensor Input Telemetry</h2>
          <select id="pred-asset-picker" style="width:auto;min-width:165px;">
            <option value="">Load registered asset…</option>
            ${assets.map((a) => `<option value="${escapeHtml(a.machine_id)}">${escapeHtml(a.machine_id)} — ${escapeHtml(a.name)}</option>`).join("")}
          </select>
        </div>

        <div class="field">
          <label for="pred-machine-id">Machine ID</label>
          <input id="pred-machine-id" type="text" maxlength="60" value="${escapeHtml(initial.machine_id)}" placeholder="e.g. MOTOR-101" />
        </div>

        <div class="form-grid-2">
          ${SENSOR_META.map(
            (s) => `
            <div class="field">
              <div class="field-head">
                <label for="pred-${s.key}">${s.label}</label>
                <span class="field-nominal">${s.nominal}</span>
              </div>
              <input id="pred-${s.key}" type="number" min="${s.min}" max="${s.max}" step="${s.step}" value="${initial[s.key]}" />
              <input id="pred-range-${s.key}" type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${initial[s.key]}" />
            </div>
          `
          ).join("")}
        </div>

        <div class="field">
          <label for="pred-notes">Operator notes (optional)</label>
          <input id="pred-notes" type="text" maxlength="300" placeholder="e.g. Post-bearing lubrication inspection" />
        </div>

        <div class="row" style="margin-top:14px;">
          <button class="btn btn-primary" id="pred-run-btn">Run &amp; Save Prediction</button>
          <button class="btn" id="pred-whatif-btn">Compare What-If Scenario</button>
        </div>
        <p class="muted" style="margin:12px 0 0;">
          Predictions scored live by the backend ML pipeline. High/moderate risk saved scans automatically generate a maintenance alert.
        </p>
      </div>

      <div class="card" id="pred-result-card">
        <div class="card-header">
          <h2>AI Prediction Output</h2>
          <span id="pred-model-badge" class="badge neutral">Ready</span>
        </div>
        <div id="pred-result-body" class="empty-state">
          Adjust sensor readings and select <strong>Run &amp; Save Prediction</strong> to generate a diagnosis.
        </div>
        <div id="pred-whatif-box"></div>

        <hr class="divider" />
        <h3>Schedule Maintenance Work Order</h3>
        <div class="form-grid-2" style="margin-top:8px;">
          <div class="field" style="margin:0;">
            <label for="pred-sched-date">Planned date</label>
            <input id="pred-sched-date" type="date" />
          </div>
          <div class="field" style="margin:0;">
            <label for="pred-sched-assignee">Assign technician</label>
            <input id="pred-sched-assignee" type="text" placeholder="e.g. R. Sharma" />
          </div>
        </div>
        <button class="btn" id="pred-schedule-btn" style="margin-top:10px;">Create Maintenance Task</button>
      </div>
    </div>
  `;

  function setInputs(obj) {
    container.querySelector("#pred-machine-id").value = obj.machine_id;
    SENSOR_META.forEach((s) => {
      container.querySelector(`#pred-${s.key}`).value = obj[s.key];
      container.querySelector(`#pred-range-${s.key}`).value = obj[s.key];
    });
  }

  function readInputs() {
    const machine_id = container.querySelector("#pred-machine-id").value.trim();
    if (!machine_id) throw new Error("Please enter a valid Machine ID.");
    const payload = {
      machine_id,
      notes: container.querySelector("#pred-notes").value.trim(),
    };
    for (const s of SENSOR_META) {
      const val = Number(container.querySelector(`#pred-${s.key}`).value);
      if (!Number.isFinite(val)) throw new Error(`Invalid number for ${s.label}`);
      payload[s.key] = val;
    }
    return payload;
  }

  function renderResult(res) {
    container.querySelector("#pred-model-badge").textContent = res.model_name;
    container.querySelector("#pred-model-badge").className = "badge accent";

    const calloutCls =
      res.risk_level === "Critical"
        ? "callout crit"
        : res.risk_level === "High" || res.risk_level === "Moderate"
        ? "callout warn"
        : "callout";

    const factorsHtml = (res.factors || [])
      .map((f) => {
        const barColor =
          f.status === "critical" ? "#cf2f46" : f.status === "warning" ? "#d98916" : "#0f6b7d";
        return `
          <div class="factor-row">
            <div class="factor-meta">
              <span><strong>${escapeHtml(f.label)}</strong> <span class="mono muted">${f.value}${f.unit} (Δ ${f.delta >= 0 ? "+" : ""}${f.delta})</span></span>
              <span class="mono" style="font-weight:700;color:${barColor};">${f.contribution_pct.toFixed(1)}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${Math.min(100, f.contribution_pct)}%;background:${barColor};"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const cd = computeCountdownParts(res.estimated_failure_date);
    const rulDays = Number(res.estimated_rul_days ?? (res.estimated_rul_hours / 24)).toFixed(1);
    const tierCls = riskClass(res.risk_level);

    container.querySelector("#pred-result-body").className = "";
    container.querySelector("#pred-result-body").innerHTML = `
      <div class="gauge-wrap">
        ${renderRiskGauge(res.risk_score, res.risk_level)}
      </div>
      <div class="countdown-banner ${tierCls}">
        <div class="countdown-header">
          <span class="countdown-title">Estimated Failure Countdown</span>
          <span class="countdown-date">Est. fail: ${escapeHtml(formatFailureDate(res.estimated_failure_date))}</span>
        </div>
        <div class="countdown-grid" data-cd-target="${escapeHtml(res.estimated_failure_date)}" data-cd-mode="grid">
          <div class="cd-unit"><strong data-cd-d>${cd.days}</strong><span>Days</span></div>
          <div class="cd-unit"><strong data-cd-h>${String(cd.hours).padStart(2, "0")}</strong><span>Hours</span></div>
          <div class="cd-unit"><strong data-cd-m>${String(cd.mins).padStart(2, "0")}</strong><span>Mins</span></div>
          <div class="cd-unit"><strong data-cd-s>${String(cd.secs).padStart(2, "0")}</strong><span>Secs</span></div>
        </div>
        <p class="muted" style="margin:8px 0 0;font-size:11.5px;">
          Estimated time before critical failure if current sensor conditions continue (AI-derived from RUL).
        </p>
      </div>
      <div class="result-stats">
        <div class="mini-stat">
          <span>Predicted Mode</span>
          <strong style="font-family:var(--font-sans);">${escapeHtml(res.failure_mode)}</strong>
        </div>
        <div class="mini-stat">
          <span>Days Remaining</span>
          <strong>~${rulDays} days</strong>
        </div>
        <div class="mini-stat">
          <span>Mode Confidence</span>
          <strong>${Number(res.mode_confidence).toFixed(1)}%</strong>
        </div>
      </div>
      <div class="${calloutCls}">
        <strong>Recommended action:</strong> ${escapeHtml(res.recommendation)}
      </div>
      <h3 style="margin-top:16px;">Top Sensor Risk Contributors</h3>
      <div class="factor-list">${factorsHtml}</div>
    `;
    updateLiveCountdowns();
  }

  async function runPrediction(saveRecord) {
    try {
      const payload = readInputs();
      payload.save_record = saveRecord;
      const btn = container.querySelector(saveRecord ? "#pred-run-btn" : "#pred-whatif-btn");
      btn.disabled = true;
      const res = await api.predict(payload);
      btn.disabled = false;

      renderResult(res);
      lastAnyResult = res;

      const whatifBox = container.querySelector("#pred-whatif-box");
      if (saveRecord) {
        lastSavedResult = res;
        whatifBox.innerHTML = res.alert_created
          ? `<div class="callout warn">Saved to SQLite history and created a maintenance alert for <strong>${escapeHtml(res.machine_id)}</strong>.</div>`
          : `<div class="callout">Prediction saved to SQLite history.</div>`;
        showToast(`Prediction saved for ${res.machine_id} (${res.risk_score.toFixed(1)}%)`, "success");
        if (onStateChange) onStateChange();
      } else {
        if (lastSavedResult) {
          const delta = res.risk_score - lastSavedResult.risk_score;
          const sign = delta >= 0 ? "+" : "";
          whatifBox.innerHTML = `
            <div class="callout">
              <strong>What-If Delta (not saved):</strong> Compared to last saved scan for <strong>${escapeHtml(lastSavedResult.machine_id)}</strong>
              (${lastSavedResult.risk_score.toFixed(1)}% → ${res.risk_score.toFixed(1)}%, <strong class="mono">${sign}${delta.toFixed(1)} pts</strong>).
            </div>
          `;
        } else {
          whatifBox.innerHTML = `<div class="callout">What-if scenario scored without saving. Run &amp; Save first to see delta comparison.</div>`;
        }
      }
    } catch (err) {
      container.querySelector("#pred-run-btn").disabled = false;
      container.querySelector("#pred-whatif-btn").disabled = false;
      showToast(err.message, "error");
    }
  }

  // Sync number inputs and range sliders
  SENSOR_META.forEach((s) => {
    const num = container.querySelector(`#pred-${s.key}`);
    const rng = container.querySelector(`#pred-range-${s.key}`);
    num.oninput = () => { rng.value = num.value; };
    rng.oninput = () => { num.value = rng.value; };
  });

  container.querySelector("#pred-asset-picker").onchange = (e) => {
    const asset = assets.find((a) => a.machine_id === e.target.value);
    if (asset) setInputs(asset);
  };

  container.querySelector("#preset-healthy").onclick = () => setInputs(PRESETS.healthy);
  container.querySelector("#preset-moderate").onclick = () => setInputs(PRESETS.moderate);
  container.querySelector("#preset-critical").onclick = () => setInputs(PRESETS.critical);

  container.querySelector("#pred-run-btn").onclick = () => runPrediction(true);
  container.querySelector("#pred-whatif-btn").onclick = () => runPrediction(false);

  container.querySelector("#pred-schedule-btn").onclick = async () => {
    const planned_date = container.querySelector("#pred-sched-date").value;
    const assignee = container.querySelector("#pred-sched-assignee").value.trim() || "Unassigned";
    if (!planned_date) {
      showToast("Select a planned maintenance date first.", "error");
      return;
    }
    try {
      const target = lastAnyResult || (await api.predict({ ...readInputs(), save_record: false }));
      await api.createAlert({
        machine_id: target.machine_id,
        risk_score: target.risk_score,
        risk_level: target.risk_level,
        failure_mode: target.failure_mode,
        assignee,
        planned_date,
        notes: target.recommendation,
      });
      showToast(`Maintenance task scheduled for ${target.machine_id}`, "success");
      if (onStateChange) onStateChange();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  // Auto-score prefilled asset immediately without saving so user sees instant feedback
  if (prefillAsset) {
    runPrediction(false);
  }
}
