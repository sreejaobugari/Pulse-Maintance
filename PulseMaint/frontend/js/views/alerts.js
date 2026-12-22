/**
 * PulseMaint — Maintenance Alerts & Work Order Queue View
 */

import { api } from "../api.js";
import { escapeHtml, formatDateTime, riskBadge, showToast } from "../utils.js";

let currentFilter = "all";

export async function renderAlerts(container, { onStateChange } = {}) {
  const data = await api.listAlerts(currentFilter);
  const { counts, alerts } = data;
  const statuses = ["Open", "Acknowledged", "In progress", "Resolved"];

  container.innerHTML = `
    <div class="page-header">
      <div>
        <div class="page-eyebrow">Maintenance Execution</div>
        <h1 id="alerts-heading">Maintenance Alerts &amp; Work Orders</h1>
        <p>Triage ML-generated alerts, assign technicians, schedule target dates, and track resolution in SQLite.</p>
      </div>
      <div class="chip-group" id="alert-filter-chips">
        <button class="chip ${currentFilter === "all" ? "active" : ""}" data-status="all">All (${Object.values(counts).reduce((a, b) => a + b, 0)})</button>
        ${statuses
          .map(
            (s) =>
              `<button class="chip ${currentFilter === s ? "active" : ""}" data-status="${escapeHtml(s)}">${escapeHtml(s)} (${counts[s] || 0})</button>`
          )
          .join("")}
      </div>
    </div>

    <div class="grid-4">
      <div class="kpi-card tone-crit"><span class="kpi-label">Open Alerts</span><span class="kpi-value">${counts.Open || 0}</span><span class="kpi-sub">Needs triage</span></div>
      <div class="kpi-card"><span class="kpi-label">Acknowledged</span><span class="kpi-value">${counts.Acknowledged || 0}</span><span class="kpi-sub">Reviewed by team</span></div>
      <div class="kpi-card tone-accent"><span class="kpi-label">In Progress</span><span class="kpi-value">${counts["In progress"] || 0}</span><span class="kpi-sub">Active maintenance</span></div>
      <div class="kpi-card tone-low"><span class="kpi-label">Resolved</span><span class="kpi-value">${counts.Resolved || 0}</span><span class="kpi-sub">Closed work orders</span></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>Risk-Prioritized Queue</h2>
        <span class="muted">${alerts.length} matching work order${alerts.length === 1 ? "" : "s"}</span>
      </div>
      ${
        alerts.length
          ? `
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Machine</th>
                <th>Risk</th>
                <th>Likely Mode</th>
                <th>Status</th>
                <th>Assigned To</th>
                <th>Planned Date</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${alerts
                .map(
                  (a) => `
                  <tr>
                    <td>
                      <div class="mono" style="font-weight:700;">${escapeHtml(a.machine_id)}</div>
                      <div class="muted" style="font-size:11px;">${formatDateTime(a.created_at)}</div>
                    </td>
                    <td>${riskBadge(a.risk_level, a.risk_score)}</td>
                    <td style="font-size:12px;">${escapeHtml(a.failure_mode)}</td>
                    <td>
                      <select data-alert-status="${escapeHtml(a.id)}" style="min-width:128px;">
                        ${statuses.map((s) => `<option value="${escapeHtml(s)}" ${s === a.status ? "selected" : ""}>${escapeHtml(s)}</option>`).join("")}
                      </select>
                    </td>
                    <td>
                      <input type="text" data-alert-assignee="${escapeHtml(a.id)}" value="${escapeHtml(a.assignee)}" maxlength="80" style="min-width:120px;" />
                    </td>
                    <td>
                      <input type="date" data-alert-date="${escapeHtml(a.id)}" value="${escapeHtml(a.planned_date)}" />
                    </td>
                    <td>
                      <div class="row" style="flex-wrap:nowrap;">
                        <button class="btn btn-primary btn-sm" data-save-alert="${escapeHtml(a.id)}">Save</button>
                        <button class="btn btn-danger btn-sm" data-del-alert="${escapeHtml(a.id)}" title="Delete alert">✕</button>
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
          : `<div class="empty-state">No maintenance alerts match the selected filter.</div>`
      }
    </div>
  `;

  container.querySelectorAll("#alert-filter-chips .chip").forEach((chip) => {
    chip.onclick = () => {
      currentFilter = chip.dataset.status;
      renderAlerts(container, { onStateChange });
    };
  });

  container.querySelectorAll("[data-save-alert]").forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.saveAlert;
      try {
        await api.updateAlert(id, {
          status: container.querySelector(`[data-alert-status="${id}"]`).value,
          assignee: container.querySelector(`[data-alert-assignee="${id}"]`).value.trim() || "Unassigned",
          planned_date: container.querySelector(`[data-alert-date="${id}"]`).value,
        });
        showToast("Work order updated.", "success");
        if (onStateChange) onStateChange();
        renderAlerts(container, { onStateChange });
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });

  container.querySelectorAll("[data-del-alert]").forEach((btn) => {
    btn.onclick = async () => {
      const id = btn.dataset.delAlert;
      if (!confirm("Delete this maintenance alert permanently?")) return;
      try {
        await api.deleteAlert(id);
        showToast("Alert deleted.", "success");
        if (onStateChange) onStateChange();
        renderAlerts(container, { onStateChange });
      } catch (err) {
        showToast(err.message, "error");
      }
    };
  });
}
