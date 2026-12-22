/**
 * PulseMaint — Shared UI Utilities
 */

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

export function riskClass(level) {
  const normalized = String(level || "").toLowerCase();
  if (normalized === "critical") return "critical";
  if (normalized === "high") return "high";
  if (normalized === "moderate") return "moderate";
  return "low";
}

export function riskColor(score) {
  if (score >= 78) return "#cf2f46";
  if (score >= 55) return "#dc5b32";
  if (score >= 30) return "#d98916";
  return "#169c6c";
}

export function riskBadge(level, score = null) {
  const cls = riskClass(level);
  const label = score !== null ? `${level} · ${Number(score).toFixed(1)}%` : `${level} risk`;
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

export function formatPct(val, digits = 1) {
  return `${(Number(val) * 100).toFixed(digits)}%`;
}

export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatFailureDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDaysLeft(rulHours) {
  const hrs = Math.max(0, Number(rulHours) || 0);
  const days = hrs / 24;
  if (days < 1) {
    return `${days.toFixed(1)} days (${Math.round(hrs)}h)`;
  }
  const whole = Math.floor(hrs / 24);
  const remH = Math.round(hrs % 24);
  return `${days.toFixed(1)} days (${whole}d ${remH}h)`;
}

export function computeCountdownParts(targetIso) {
  const target = new Date(targetIso).getTime();
  if (!Number.isFinite(target)) return { days: 0, hours: 0, mins: 0, secs: 0, overdue: false };
  const diffSec = Math.max(0, Math.floor((target - Date.now()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return { days, hours, mins, secs, overdue: diffSec === 0 };
}

export function formatLiveCountdownString(targetIso) {
  const { days, hours, mins, secs, overdue } = computeCountdownParts(targetIso);
  if (overdue) return "DUE NOW";
  const hh = String(hours).padStart(2, "0");
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return `${days}d ${hh}h ${mm}m ${ss}s`;
}

export function updateLiveCountdowns() {
  document.querySelectorAll("[data-cd-target]").forEach((el) => {
    const target = el.dataset.cdTarget;
    if (!target) return;
    const mode = el.dataset.cdMode || "inline";
    if (mode === "inline") {
      el.textContent = formatLiveCountdownString(target);
    } else if (mode === "grid") {
      const p = computeCountdownParts(target);
      const set = (sel, val) => {
        const node = el.querySelector(sel);
        if (node) node.textContent = String(val).padStart(sel === "[data-cd-d]" ? 1 : 2, "0");
      };
      set("[data-cd-d]", p.days);
      set("[data-cd-h]", p.hours);
      set("[data-cd-m]", p.mins);
      set("[data-cd-s]", p.secs);
    }
  });
}

export function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.2s ease";
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

export function exportToCsv(filename, rows) {
  if (!rows || !rows.length) {
    showToast("No records available to export.", "error");
    return;
  }
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(","),
    ...rows.map((row) =>
      headers
        .map((key) => {
          const val = row[key] ?? "";
          const str = typeof val === "object" ? JSON.stringify(val) : String(val);
          return `"${str.replace(/"/g, '""')}"`;
        })
        .join(",")
    ),
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Exported ${rows.length} rows to ${filename}`, "success");
}
