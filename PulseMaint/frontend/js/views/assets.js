/**
 * PulseMaint — Asset Registry View (Manage Monitored Industrial Equipment)
 */

import { api } from "../api.js";
import { escapeHtml, formatFailureDate, riskBadge, showToast } from "../utils.js";

export async function renderAssets(container, { openPredictWithAsset, onStateChange } = {}) {
  const assets = await api.listAssets();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Equipment Master</div>
        <h1 id="assets-heading">Asset Registry</h1>
        <p>Register new industrial machines, inspect baseline telemetry, or launch diagnostics directly.</p>
      </div>
    </div>

    <div class="grid-main-side">
      <div class="card">
        <div class="card-header">
          <h2>Registered Machines</h2>
          <span class="badge neutral">${assets.length} total</span>
        </div>
        ${
          assets.length
            ? `
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID &amp; Name</th>
                  <th>Type / Zone</th>
                  <th>Countdown</th>
                  <th>Live Risk</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${assets
                  .map(
                    (a) => `
                    <tr>
                      <td>
                        <div class="mono" style="font-weight:700;">${escapeHtml(a.machine_id)}</div>
                        <div class="muted" style="font-size:11.5px;">${escapeHtml(a.name)}</div>
                      </td>
                      <td>
                        <div>${escapeHtml(a.machine_type)}</div>
                        <div class="muted" style="font-size:11.5px;">${escapeHtml(a.zone)}</div>
                      </td>
                      <td class="mono" style="white-space:nowrap;">
                        <strong>~${Number(a.prediction.estimated_rul_days ?? (a.prediction.estimated_rul_hours / 24)).toFixed(1)}d</strong>
                        <div class="muted" style="font-size:10.5px;">${escapeHtml(formatFailureDate(a.prediction.estimated_failure_date))}</div>
                      </td>
                      <td>${riskBadge(a.prediction.risk_level, a.prediction.risk_score)}</td>
                      <td>
                        <div class="row" style="flex-wrap:nowrap;">
                          <button class="btn btn-sm" data-asset-predict="${escapeHtml(a.machine_id)}">Predict</button>
                          <button class="btn btn-danger btn-sm" data-asset-del="${escapeHtml(a.machine_id)}" title="Remove asset">✕</button>
                        </div>
                      </td>
                    </tr>
                  `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `
            : `<div class="empty-state">No assets registered yet.</div>`
        }
      </div>

      <div class="card">
        <div class="card-header">
          <h2>Add / Update Asset</h2>
        </div>
        <form id="asset-form">
          <div class="form-grid-2">
            <div class="field">
              <label for="as-id">Machine ID</label>
              <input id="as-id" type="text" required placeholder="e.g. PUMP-210" />
            </div>
            <div class="field">
              <label for="as-type">Equipment Type</label>
              <select id="as-type">
                <option>Induction Motor</option>
                <option>Hydraulic Pump</option>
                <option>Rotary Compressor</option>
                <option>Gas Turbine</option>
                <option>CNC Spindle</option>
                <option>Conveyor Drive</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="as-name">Display Name</label>
            <input id="as-name" type="text" required placeholder="e.g. Secondary Boiler Feed Pump" />
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="as-zone">Facility Zone</label>
              <input id="as-zone" type="text" required value="Line A — North" />
            </div>
            <div class="field">
              <label for="as-hours">Operating Hours</label>
              <input id="as-hours" type="number" min="0" step="1" value="1250" />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field"><label for="as-temp">Temp (°C)</label><input id="as-temp" type="number" step="0.1" value="62" /></div>
            <div class="field"><label for="as-vib">Vibration (mm/s)</label><input id="as-vib" type="number" step="0.1" value="2.5" /></div>
            <div class="field"><label for="as-press">Pressure (bar)</label><input id="as-press" type="number" step="0.1" value="5.3" /></div>
            <div class="field"><label for="as-volt">Voltage (V)</label><input id="as-volt" type="number" step="0.1" value="230" /></div>
          </div>
          <div class="field"><label for="as-rpm">Rotational Speed (RPM)</label><input id="as-rpm" type="number" step="1" value="1475" /></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Save Asset to Registry</button>
        </form>
      </div>
    </div>
  `;

  container.querySelector("#asset-form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api.createAsset({
        machine_id: container.querySelector("#as-id").value.trim().toUpperCase(),
        name: container.querySelector("#as-name").value.trim(),
        machine_type: container.querySelector("#as-type").value,
        zone: container.querySelector("#as-zone").value.trim(),
        operating_hours: Number(container.querySelector("#as-hours").value),
        temperature: Number(container.querySelector("#as-temp").value),
        vibration: Number(container.querySelector("#as-vib").value),
        pressure: Number(container.querySelector("#as-press").value),
        voltage: Number(container.querySelector("#as-volt").value),
        rpm: Number(container.querySelector("#as-rpm").value),
      });
      showToast("Asset saved to SQLite registry.", "success");
      if (onStateChange) onStateChange();
      renderAssets(container, { openPredictWithAsset, onStateChange });
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  container.querySelectorAll("[data-asset-predict]").forEach((btn) => {
    btn.onclick = () => {
      const target = assets.find((a) => a.machine_id === btn.dataset.assetPredict);
      if (target && openPredictWithAsset) openPredictWithAsset(target);
    };
  });

  container.querySelectorAll("[data-asset-del]").forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.assetDel;
      if (!confirm(`Remove '${id}' from the asset registry?`)) return;
      try {
        await api.deleteAsset(id);
        showToast(`Removed asset ${id}.`, "success");
        if (onStateChange) onStateChange();
        renderAssets(container, { openPredictWithAsset, onStateChange });
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });
}
