/**
 * PulseMaint — Lightweight Precision SVG Chart Builders
 *
 * Zero external charting libraries needed — renders crisp, responsive
 * vector graphics styled directly with design tokens.
 */

import { escapeHtml, riskColor } from "./utils.js";

/**
 * Render an area + line chart for sensor telemetry or prediction history.
 */
export function renderAreaChart({
  values = [],
  labels = [],
  color = "#0f6b7d",
  unit = "",
  height = 220,
  minVal = null,
  maxVal = null,
}) {
  if (!values.length) {
    return `<div class="empty-state">No data points available yet.</div>`;
  }

  const width = 640;
  const padL = 48;
  const padR = 18;
  const padT = 18;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const dataMin = minVal !== null ? minVal : Math.min(...values);
  const dataMax = maxVal !== null ? maxVal : Math.max(...values);
  const span = Math.max(1e-3, dataMax - dataMin);
  const lo = minVal !== null ? minVal : dataMin - span * 0.1;
  const hi = maxVal !== null ? maxVal : dataMax + span * 0.12;
  const range = Math.max(1e-3, hi - lo);

  const pts = values.map((v, i) => {
    const x = padL + (i / Math.max(1, values.length - 1)) * innerW;
    const y = padT + innerH - ((v - lo) / range) * innerH;
    return [x, y];
  });

  const linePath = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${pts[pts.length - 1][0].toFixed(1)},${(padT + innerH).toFixed(1)} L${pts[0][0].toFixed(1)},${(padT + innerH).toFixed(1)} Z`;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const y = padT + innerH * (1 - t);
      const val = lo + range * t;
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#e6ebf2" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#6f7e91">${val.toFixed(val >= 100 ? 0 : 1)}</text>
      `;
    })
    .join("");

  const firstLbl = labels[0] ? escapeHtml(labels[0]) : "Start";
  const midLbl = labels[Math.floor(labels.length / 2)] ? escapeHtml(labels[Math.floor(labels.length / 2)]) : "";
  const lastLbl = labels[labels.length - 1] ? escapeHtml(labels[labels.length - 1]) : "Latest";

  const dots = pts
    .map(
      ([x, y], idx) =>
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${idx === pts.length - 1 ? 4.2 : 2.3}" fill="${color}" stroke="#ffffff" stroke-width="1.4"><title>${escapeHtml(labels[idx] || `#${idx + 1}`)}: ${Number(values[idx]).toFixed(1)}${unit}</title></circle>`
    )
    .join("");

  const gradId = `grad-${Math.random().toString(36).slice(2, 8)}`;

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.22" />
          <stop offset="100%" stop-color="${color}" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaPath}" fill="url(#${gradId})" />
      <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
      ${dots}
      <text x="${padL}" y="${height - 7}" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#6f7e91">${firstLbl}</text>
      ${midLbl ? `<text x="${padL + innerW / 2}" y="${height - 7}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#6f7e91">${midLbl}</text>` : ""}
      <text x="${width - padR}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#6f7e91">${lastLbl}</text>
    </svg>
  `;
}

/**
 * Render a semi-circular industrial risk gauge (0–100%).
 */
export function renderRiskGauge(score, tier) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const color = riskColor(clamped);
  const radius = 84;
  const cx = 110;
  const cy = 104;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return `
    <svg viewBox="0 0 220 124" width="228" height="128" role="img" aria-label="Failure risk ${clamped.toFixed(1)}%">
      <path
        d="M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}"
        fill="none"
        stroke="#e8edf4"
        stroke-width="15"
        stroke-linecap="round"
      />
      <path
        d="M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}"
        fill="none"
        stroke="${color}"
        stroke-width="15"
        stroke-linecap="round"
        stroke-dasharray="${circumference.toFixed(1)}"
        stroke-dashoffset="${dashOffset.toFixed(1)}"
        style="transition: stroke-dashoffset 0.45s ease, stroke 0.25s ease;"
      />
      <text x="${cx}" y="${cy - 20}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="34" font-weight="700" fill="#141d28">${clamped.toFixed(1)}%</text>
      <text x="${cx}" y="${cy + 2}" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="700" fill="${color}" letter-spacing="0.06em">${escapeHtml(String(tier).toUpperCase())} RISK</text>
      <text x="${cx - radius}" y="${cy + 18}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" fill="#6f7e91">0%</text>
      <text x="${cx + radius}" y="${cy + 18}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" fill="#6f7e91">100%</text>
    </svg>
  `;
}

/**
 * Render a horizontal donut chart summarizing risk distribution.
 */
export function renderDonutChart(segments = []) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (!total) {
    return `<div class="empty-state">No saved predictions yet.</div>`;
  }
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const circles = segments
    .filter((s) => s.value > 0)
    .map((s) => {
      const len = (s.value / total) * circumference;
      const el = `<circle cx="70" cy="70" r="${radius}" fill="none" stroke="${s.color}" stroke-width="18" stroke-dasharray="${len.toFixed(2)} ${circumference.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 70 70)" />`;
      offset += len;
      return el;
    })
    .join("");

  const legend = segments
    .map(
      (s) => `
      <div class="between" style="font-size:12.5px;padding:4px 0;">
        <span style="display:flex;align-items:center;gap:8px;">
          <span style="width:9px;height:9px;border-radius:3px;background:${s.color};display:inline-block;"></span>
          ${escapeHtml(s.label)}
        </span>
        <strong class="mono">${s.value} <span class="muted">(${Math.round((s.value / total) * 100)}%)</span></strong>
      </div>
    `
    )
    .join("");

  return `
    <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
      <svg viewBox="0 0 140 140" width="136" height="136" style="flex-shrink:0;">
        <circle cx="70" cy="70" r="${radius}" fill="none" stroke="#edf1f6" stroke-width="18" />
        ${circles}
        <text x="70" y="68" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="22" font-weight="700" fill="#141d28">${total}</text>
        <text x="70" y="84" text-anchor="middle" font-size="10.5" fill="#6f7e91">SCANS</text>
      </svg>
      <div style="flex:1;min-width:140px;">${legend}</div>
    </div>
  `;
}

/**
 * Render multi-model ROC curve comparison SVG.
 */
export function renderRocChart(rocCurves = {}) {
  const palette = {
    logistic_regression: "#0f6b7d",
    random_forest: "#d98916",
    gradient_boosting: "#cf2f46",
  };
  const width = 460;
  const height = 280;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const y = padT + innerH * (1 - t);
      const x = padL + innerW * t;
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#e6ebf2" stroke-dasharray="3 3" />
        <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + innerH}" stroke="#e6ebf2" stroke-dasharray="3 3" />
        <text x="${padL - 7}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10" fill="#6f7e91">${t.toFixed(2)}</text>
        <text x="${x.toFixed(1)}" y="${height - 16}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" fill="#6f7e91">${t.toFixed(2)}</text>
      `;
    })
    .join("");

  const paths = Object.entries(rocCurves)
    .map(([key, curve]) => {
      const pts = (curve.points || [])
        .map((p) => `${(padL + p.fpr * innerW).toFixed(1)},${(padT + (1 - p.tpr) * innerH).toFixed(1)}`)
        .join(" ");
      return `<polyline points="${pts}" fill="none" stroke="${palette[key] || "#0f6b7d"}" stroke-width="2.4" stroke-linejoin="round" />`;
    })
    .join("");

  const legend = Object.entries(rocCurves)
    .map(
      ([key, curve]) => `
        <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;margin-right:14px;">
          <span style="width:12px;height:3px;border-radius:2px;background:${palette[key] || "#0f6b7d"};display:inline-block;"></span>
          <strong>${escapeHtml(curve.display_name)}</strong>
          <span class="mono muted">${(curve.roc_auc * 100).toFixed(1)}%</span>
        </span>
      `
    )
    .join("");

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="ROC curves">
      ${grid}
      <line x1="${padL}" y1="${padT + innerH}" x2="${padL + innerW}" y2="${padT}" stroke="#9fb0c4" stroke-width="1.3" stroke-dasharray="5 4" />
      ${paths}
      <text x="${padL + innerW / 2}" y="${height - 2}" text-anchor="middle" font-size="10.5" fill="#4a586b">False Positive Rate (1 − Specificity)</text>
      <text x="12" y="${padT + innerH / 2}" text-anchor="middle" font-size="10.5" fill="#4a586b" transform="rotate(-90 12 ${padT + innerH / 2})">True Positive Rate (Recall)</text>
    </svg>
    <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;">${legend}</div>
  `;
}
