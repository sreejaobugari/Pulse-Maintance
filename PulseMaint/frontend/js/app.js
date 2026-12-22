/**
 * PulseMaint — Application Entrypoint & Router
 */

import { api } from "./api.js";
import { renderAlerts } from "./views/alerts.js";
import { renderAssets } from "./views/assets.js";
import { renderBatch } from "./views/batch.js";
import { renderHistory } from "./views/history.js";
import { renderModel } from "./views/model.js";
import { renderOverview } from "./views/overview.js";
import { renderPredict } from "./views/predict.js";
import { showToast, updateLiveCountdowns } from "./utils.js";

const ROUTES = [
  {
    id: "overview",
    label: "Overview",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  },
  {
    id: "predict",
    label: "Failure Prediction",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>`,
  },
  {
    id: "batch",
    label: "Batch Analysis",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>`,
  },
  {
    id: "alerts",
    label: "Maintenance Alerts",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  },
  {
    id: "history",
    label: "Prediction History",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>`,
  },
  {
    id: "assets",
    label: "Asset Registry",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M14 10h4M14 14h4"/></svg>`,
  },
  {
    id: "model",
    label: "Model Evaluation",
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="m7 14 4-4 4 3 5-6"/></svg>`,
  },
];

let pendingAsset = null;
let openAlertCount = 0;

function renderSidebarNav(activeId) {
  const nav = document.getElementById("sidebar-nav");
  nav.innerHTML = ROUTES.map(
    (r) => `
      <button class="nav-item ${r.id === activeId ? "active" : ""}" data-route="${r.id}">
        ${r.icon}
        <span>${r.label}</span>
        ${r.id === "alerts" && openAlertCount > 0 ? `<span class="nav-badge">${openAlertCount}</span>` : ""}
      </button>
    `
  ).join("");
  nav.querySelectorAll("[data-route]").forEach((btn) => {
    btn.onclick = () => {
      document.querySelector(".sidebar").classList.remove("open");
      navigate(btn.dataset.route);
    };
  });
}

async function refreshGlobalIndicators() {
  try {
    const [health, alertData] = await Promise.all([api.health(), api.listAlerts("all")]);
    document.getElementById("engine-dot").className = "status-dot online";
    document.getElementById("engine-title").textContent = "ML Engine Ready";
    document.getElementById("engine-sub").textContent = `${health.test_rows} test rows · SQLite`;
    document.getElementById("active-model-chip").textContent = `Model: ${health.best_model}`;
    openAlertCount =
      (alertData.counts.Open || 0) +
      (alertData.counts.Acknowledged || 0) +
      (alertData.counts["In progress"] || 0);
    renderSidebarNav(currentRoute());
  } catch {
    document.getElementById("engine-dot").className = "status-dot offline";
    document.getElementById("engine-title").textContent = "API Offline";
    document.getElementById("engine-sub").textContent = "Start FastAPI backend";
    document.getElementById("active-model-chip").textContent = "Disconnected";
  }
}

function currentRoute() {
  const hash = location.hash.replace(/^#/, "");
  return ROUTES.some((r) => r.id === hash) ? hash : "overview";
}

function openPredictWithAsset(asset) {
  pendingAsset = asset;
  navigate("predict");
}

async function navigate(routeId) {
  const target = ROUTES.some((r) => r.id === routeId) ? routeId : "overview";
  if (location.hash !== `#${target}`) {
    history.pushState(null, "", `#${target}`);
  }
  document.querySelectorAll(".view").forEach((el) => {
    el.classList.toggle("active", el.id === `view-${target}`);
  });
  document.getElementById("crumb-title").textContent = ROUTES.find((r) => r.id === target).label;
  renderSidebarNav(target);

  const container = document.getElementById(`view-${target}`);
  const context = {
    navigate,
    openPredictWithAsset,
    onStateChange: refreshGlobalIndicators,
  };

  try {
    if (target === "overview") await renderOverview(container, context);
    else if (target === "predict") {
      const prefill = pendingAsset;
      pendingAsset = null;
      await renderPredict(container, { ...context, prefillAsset: prefill });
    } else if (target === "batch") await renderBatch(container, context);
    else if (target === "alerts") await renderAlerts(container, context);
    else if (target === "history") await renderHistory(container, context);
    else if (target === "assets") await renderAssets(container, context);
    else if (target === "model") await renderModel(container, context);
  } catch (err) {
    container.innerHTML = `<div class="callout crit"><strong>Failed to load view:</strong> ${err.message}. Ensure the FastAPI backend is running.</div>`;
    showToast(err.message, "error");
  }
}

document.getElementById("mobile-menu-btn").onclick = () => {
  document.querySelector(".sidebar").classList.toggle("open");
};

window.addEventListener("hashchange", () => navigate(currentRoute()));

(async function init() {
  renderSidebarNav(currentRoute());
  await refreshGlobalIndicators();
  await navigate(currentRoute());
  updateLiveCountdowns();
  setInterval(updateLiveCountdowns, 1000);
})();
