/**
 * PulseMaint — Model Evaluation & LIVE Threshold Explorer View
 *
 * Uses REAL scikit-learn metrics and REAL held-out test probabilities
 * from 6 completely unseen industrial machines (group-split by machine_id).
 */

import { api } from "../api.js";
import { renderRocChart } from "../charts.js";
import { escapeHtml, formatPct } from "../utils.js";

export async function renderModel(container) {
  const data = await api.modelMetrics();
  const bestKey = data.best_model_key;
  const best = data.models[bestKey];
  let activeModelKey = bestKey;
  let activeThreshold = 0.5;

  const modelKeys = Object.keys(data.models);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">ML Diagnostics · Real Evaluation</div>
        <h1 id="model-heading">Model Evaluation &amp; Threshold Lab</h1>
        <p>Benchmarked on ${data.dataset.test_rows.toLocaleString()} held-out sensor readings from ${data.dataset.test_machines.length} completely unseen machines (zero leakage group split).</p>
      </div>
      <span class="badge accent">Selected: ${escapeHtml(data.best_model_name)}</span>
    </div>

    <div class="grid-4">
      <div class="kpi-card tone-accent"><span class="kpi-label">Accuracy (${escapeHtml(best.display_name)})</span><span class="kpi-value">${formatPct(best.accuracy)}</span><span class="kpi-sub">At 0.50 default threshold</span></div>
      <div class="kpi-card"><span class="kpi-label">Recall (Sensitivity)</span><span class="kpi-value">${formatPct(best.recall)}</span><span class="kpi-sub">Failures caught early</span></div>
      <div class="kpi-card"><span class="kpi-label">F1 Score</span><span class="kpi-value">${formatPct(best.f1)}</span><span class="kpi-sub">Precision / recall balance</span></div>
      <div class="kpi-card tone-low"><span class="kpi-label">ROC AUC</span><span class="kpi-value">${formatPct(best.roc_auc)}</span><span class="kpi-sub">Ranking quality</span></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h2>Model Comparison (Held-Out Test Set)</h2>
          <span class="muted">${data.dataset.total_rows.toLocaleString()} total rows</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Acc</th>
                <th>Prec</th>
                <th>Recall</th>
                <th>F1</th>
                <th>ROC AUC</th>
              </tr>
            </thead>
            <tbody>
              ${modelKeys
                .map((key) => {
                  const m = data.models[key];
                  const isBest = key === bestKey;
                  return `
                    <tr class="${isBest ? "row-best" : ""}">
                      <td>
                        <strong>${escapeHtml(m.display_name)}</strong>
                        ${isBest ? `<span class="badge accent" style="margin-left:6px;padding:2px 7px;">Best</span>` : ""}
                      </td>
                      <td class="mono">${formatPct(m.accuracy)}</td>
                      <td class="mono">${formatPct(m.precision)}</td>
                      <td class="mono">${formatPct(m.recall)}</td>
                      <td class="mono">${formatPct(m.f1)}</td>
                      <td class="mono" style="font-weight:700;">${formatPct(m.roc_auc)}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
        <div class="callout" style="margin-top:14px;">
          <strong>Leak-free split:</strong> Trained on <strong>${data.dataset.train_machines.length} machines</strong> (${data.dataset.train_rows.toLocaleString()} rows) and evaluated on <strong>${data.dataset.test_machines.length} unseen machines</strong>: <span class="mono">${escapeHtml(data.dataset.test_machines.join(", "))}</span>.
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>ROC Curve Comparison</h2>
          <span class="muted">True vs. false positive rate</span>
        </div>
        ${renderRocChart(data.roc_curves)}
      </div>
    </div>

    <div class="grid-main-side">
      <div class="card">
        <div class="card-header">
          <div>
            <h2>Live Decision Threshold Explorer</h2>
            <p class="muted" style="margin:2px 0 0;">Dynamically recalculates confusion matrix &amp; metrics on real held-out probabilities.</p>
          </div>
          <select id="mod-select" style="width:auto;min-width:175px;">
            ${modelKeys
              .map(
                (k) => `<option value="${k}" ${k === activeModelKey ? "selected" : ""}>${escapeHtml(data.models[k].display_name)}</option>`
              )
              .join("")}
          </select>
        </div>

        <div class="between" style="margin-bottom:4px;">
          <label for="mod-threshold" style="margin:0;">Classification Threshold</label>
          <strong class="mono" id="mod-threshold-val" style="font-size:16px;color:var(--accent);">0.50</strong>
        </div>
        <input id="mod-threshold" type="range" min="0.10" max="0.90" step="0.02" value="0.50" />
        <div class="between muted" style="font-size:11px;margin-bottom:14px;">
          <span>0.10 (Catch more failures)</span>
          <span>0.50 (Balanced)</span>
          <span>0.90 (Fewer false alarms)</span>
        </div>

        <div id="mod-live-cm"></div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>Feature Importances</h2>
          <span class="badge neutral" id="mod-fi-label">${escapeHtml(best.display_name)}</span>
        </div>
        <div id="mod-fi-list" class="factor-list"></div>
      </div>
    </div>
  `;

  function renderFeatureImportances(modelKey) {
    const model = data.models[modelKey];
    container.querySelector("#mod-fi-label").textContent = model.display_name;
    const list = (model.feature_importances || []).slice(0, 8);
    const maxImp = Math.max(...list.map((i) => i.importance), 0.01);
    container.querySelector("#mod-fi-list").innerHTML = list
      .map(
        (item) => `
        <div class="factor-row">
          <div class="factor-meta">
            <span>${escapeHtml(item.label)}</span>
            <strong class="mono">${(item.importance * 100).toFixed(1)}%</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${(item.importance / maxImp) * 100}%;background:#0f6b7d;"></div>
          </div>
        </div>
      `
      )
      .join("");
  }

  async function refreshThreshold() {
    const res = await api.modelThreshold(activeThreshold, activeModelKey);
    const cm = res.confusion_matrix;
    container.querySelector("#mod-threshold-val").textContent = Number(activeThreshold).toFixed(2);
    container.querySelector("#mod-live-cm").innerHTML = `
      <div class="cm-grid">
        <div class="cm-cell good"><strong>${cm.tn}</strong><span>True Negatives (Healthy OK)</span></div>
        <div class="cm-cell err"><strong>${cm.fp}</strong><span>False Positives (False Alarms)</span></div>
        <div class="cm-cell err"><strong>${cm.fn}</strong><span>False Negatives (Missed Failures)</span></div>
        <div class="cm-cell good"><strong>${cm.tp}</strong><span>True Positives (Caught Failures)</span></div>
      </div>
      <div class="grid-4" style="grid-template-columns:repeat(4,1fr);margin:14px 0 0;gap:8px;">
        <div class="mini-stat"><span>Accuracy</span><strong>${formatPct(res.accuracy)}</strong></div>
        <div class="mini-stat"><span>Precision</span><strong>${formatPct(res.precision)}</strong></div>
        <div class="mini-stat"><span>Recall</span><strong>${formatPct(res.recall)}</strong></div>
        <div class="mini-stat"><span>F1 Score</span><strong>${formatPct(res.f1)}</strong></div>
      </div>
      <p class="muted" style="margin:10px 0 0;">
        At threshold <strong class="mono">${Number(res.threshold).toFixed(2)}</strong>,
        <strong class="mono">${formatPct(res.flagged_rate)}</strong> of the ${res.sample_count} test readings trigger maintenance alerts
        (Specificity: <strong class="mono">${formatPct(res.specificity)}</strong>).
      </p>
    `;
  }

  container.querySelector("#mod-threshold").oninput = (e) => {
    activeThreshold = Number(e.target.value);
    refreshThreshold();
  };

  container.querySelector("#mod-select").onchange = (e) => {
    activeModelKey = e.target.value;
    renderFeatureImportances(activeModelKey);
    refreshThreshold();
  };

  renderFeatureImportances(activeModelKey);
  await refreshThreshold();
}
