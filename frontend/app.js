"use strict";

const profileDefaults = {
  datacenter: {
    capacity: "180",
    sunHours: "4.5",
    efficiency: "80",
    intensity: "0.42",
    battery: "500",
    price: "0.12",
  },
  home: {
    capacity: "8",
    sunHours: "4.5",
    efficiency: "80",
    intensity: "0.42",
    battery: "10",
    price: "0.18",
  },
};

const settingsIds = {
  capacity: "solar-capacity",
  sunHours: "sun-hours",
  efficiency: "system-efficiency",
  intensity: "grid-intensity",
  battery: "battery-capacity",
  price: "grid-price",
};

const profiles = {
  datacenter: {
    label: "Data centre",
    history: createDemoHistory("datacenter"),
    source: "Synthetic demo",
    hasSolarHistory: true,
  },
  home: {
    label: "Home solar",
    history: createDemoHistory("home"),
    source: "Synthetic demo",
    hasSolarHistory: true,
  },
};

let activeProfile = "datacenter";
let profileSettings = structuredClone(profileDefaults);
let analysisRequestId = 0;

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const decimalFormatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const $ = (id) => document.getElementById(id);

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateOffsetKey(daysAgo) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return localDateKey(date);
}

function createDemoHistory(profile) {
  const isDataCenter = profile === "datacenter";
  const baseDemand = isDataCenter ? 1180 : 25;
  const capacity = isDataCenter ? 180 : 8;
  const sunHours = 4.5;
  const efficiency = 0.8;
  const history = [];

  for (let daysAgo = 27; daysAgo >= 0; daysAgo--) {
    const date = dateOffsetKey(daysAgo);
    const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
    const workingDay = dayOfWeek >= 1 && dayOfWeek <= 5;
    const wave = Math.sin(daysAgo * 1.31) * 0.035 + Math.cos(daysAgo * 0.47) * 0.025;
    const trend = (27 - daysAgo) * (isDataCenter ? 0.0012 : 0.0007);
    const weekdayShift = isDataCenter ? (workingDay ? 0.035 : -0.035) : (workingDay ? -0.025 : 0.07);
    const consumption = baseDemand * (1 + weekdayShift + wave + trend);
    const weatherFactor = 0.69 + Math.sin(daysAgo * 0.79) * 0.2 + Math.cos(daysAgo * 0.21) * 0.1;
    const solar = capacity * sunHours * efficiency * Math.max(0.2, Math.min(1.05, weatherFactor));
    history.push({
      date,
      consumption: Number(consumption.toFixed(2)),
      solar: Number(solar.toFixed(2)),
    });
  }

  return history;
}

function setDataMessage(message, isError = false) {
  const element = $("data-message");
  element.textContent = message;
  element.classList.toggle("message-error", isError);
}

function setInputError(message) {
  const error = $("input-error");
  error.textContent = message;
  error.hidden = !message;
}

function clearForecast(message = "Correct the highlighted site inputs to run the forecast.") {
  for (const id of ["metric-demand", "metric-solar", "metric-grid", "metric-emissions"]) {
    $(id).textContent = "—";
  }
  $("demand-model").textContent = "Waiting for valid site inputs";
  $("grid-share").textContent = "Forecast unavailable";
  $("carbon-saved").textContent = "Forecast unavailable";
  $("coverage-label").textContent = "—% solar coverage";
  $("balance-solar").style.width = "0%";
  $("balance-grid").style.width = "0%";
  $("legend-solar-value").textContent = "—";
  $("legend-grid-value").textContent = "—";
  $("surplus-label").textContent = "— surplus";
  $("agent-intro").textContent = message;
  $("agent-summary").replaceChildren();
  $("recommendation-list").replaceChildren();
  $("model-selection").textContent = message;
  $("estimate-footnote").textContent = message;
  $("analysis-stamp").textContent = "Forecast paused";
  $("agent-state-text").textContent = "INPUTS NEEDED";
  $("agent-state").classList.add("needs-input");
  $("agent-state").setAttribute("aria-label", "Agent waiting for valid inputs");
}

function formatNumber(value) {
  return Number.isFinite(value) ? formatter.format(value) : "—";
}

function formatPrecise(value) {
  return Number.isFinite(value) ? decimalFormatter.format(value) : "—";
}

function readSettings() {
  const fields = [
    ["capacity", "Solar array size", 0, 1_000_000],
    ["sunHours", "Peak sun hours", 0, 15],
    ["efficiency", "System efficiency", 1, 100],
    ["intensity", "Grid carbon intensity", 0, 10],
    ["battery", "Battery capacity", 0, 1_000_000],
    ["price", "Grid energy price", 0, 1_000],
  ];
  const settings = {};

  for (const [key, label, min, max] of fields) {
    const raw = $(settingsIds[key]).value.trim();
    const value = Number(raw);
    if (raw === "" || !Number.isFinite(value) || value < min || value > max) {
      throw new RangeError(`${label} must be a number from ${min} to ${max}.`);
    }
    settings[key] = value;
  }

  return settings;
}

function saveActiveSettings() {
  profileSettings[activeProfile] = Object.fromEntries(
    Object.entries(settingsIds).map(([key, id]) => [key, $(id).value]),
  );
}

function showProfile(profile) {
  if (profile === activeProfile) return;
  saveActiveSettings();
  activeProfile = profile;
  for (const [key, id] of Object.entries(settingsIds)) {
    $(id).value = profileSettings[profile][key];
  }

  const data = profiles[profile].history;
  $("profile-datacenter").classList.toggle("active", profile === "datacenter");
  $("profile-home").classList.toggle("active", profile === "home");
  $("profile-datacenter").setAttribute("aria-pressed", String(profile === "datacenter"));
  $("profile-home").setAttribute("aria-pressed", String(profile === "home"));
  setDataMessage(`${profiles[profile].source} · ${data.length} observed days for ${profiles[profile].label.toLowerCase()}.`);
  setInputError("");
  analyze();
}

async function analyze() {
  const requestId = ++analysisRequestId;
  const history = profiles[activeProfile].history.slice().sort((a, b) => a.date.localeCompare(b.date));
  if (!history.length) {
    clearForecast();
    setDataMessage("Add daily readings or load the synthetic demo to get started.", true);
    return;
  }

  let settings;
  try {
    settings = readSettings();
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    clearForecast();
    setInputError(error.message);
    return;
  }

  setInputError("");
  $("agent-state-text").textContent = "ANALYZING";

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile: activeProfile,
        history,
        settings,
        hasSolarHistory: profiles[activeProfile].hasSolarHistory,
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      const detail = Array.isArray(result.detail)
        ? result.detail.map((issue) => issue.msg).join(" ")
        : result.detail;
      throw new Error(detail || "The API rejected the analysis request.");
    }
    if (requestId !== analysisRequestId) return;

    renderMetrics(result);
    renderHistory(result.history, result.trendPct);
    renderRecommendations(result);
  } catch (error) {
    if (requestId !== analysisRequestId) return;
    clearForecast("The analysis service is unavailable. Start FastAPI using the command in README.md.");
    $("agent-state-text").textContent = "BACKEND OFFLINE";
    $("agent-state").setAttribute("aria-label", "Backend unavailable");
    setInputError(
      error instanceof TypeError
        ? "Cannot reach the Solara API. Start the FastAPI server with the run command in README.md."
        : `Analysis failed: ${error.message}`,
    );
  }
}

function renderMetrics(result) {
  const {
    history, scores, forecastModel, forecastDate, demand, solar, directSolar,
    gridImport, surplus, carbonAvoided, emissions, costAvoided, coverage,
  } = result;
  const formattedForecastDate = new Date(`${forecastDate}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  $("forecast-date").textContent = `· ${formattedForecastDate}`;
  $("balance-track").setAttribute(
    "aria-label",
    `Tomorrow's demand: ${formatNumber(directSolar)} kilowatt-hours direct solar and ${formatNumber(gridImport)} kilowatt-hours grid import.`,
  );
  $("metric-demand").textContent = formatNumber(demand);
  $("metric-solar").textContent = formatNumber(solar);
  $("metric-grid").textContent = formatNumber(gridImport);
  $("metric-emissions").textContent = formatNumber(emissions);
  $("demand-model").textContent = forecastModel === "weekday" ? "Weekday-pattern forecast" : "Recent-week average forecast";
  $("grid-share").textContent = `${formatNumber(demand > 0 ? (gridImport / demand) * 100 : 0)}% of demand estimated from grid`;
  $("carbon-saved").textContent = `${formatNumber(carbonAvoided)} kg avoided · ${formatPrecise(costAvoided)} tariff units`;
  $("coverage-label").textContent = `${formatNumber(coverage)}% solar coverage`;
  $("balance-solar").style.width = `${Math.max(0, Math.min(100, coverage))}%`;
  $("balance-grid").style.width = `${Math.max(0, Math.min(100, 100 - coverage))}%`;
  $("legend-solar-value").textContent = `${formatNumber(directSolar)} kWh`;
  $("legend-grid-value").textContent = `${formatNumber(gridImport)} kWh`;
  $("surplus-label").textContent = surplus > 0 ? `${formatNumber(surplus)} kWh potential surplus` : "No forecast surplus";
  $("history-count").textContent = `${history.length} observed day${history.length === 1 ? "" : "s"}`;
  $("mae-average").textContent = scores ? formatNumber(scores.recent.mae) : "—";
  $("mae-weekday").textContent = scores ? formatNumber(scores.weekday.mae) : "—";
  $("model-selection").textContent = scores
    ? `${forecastModel === "weekday" ? "Weekday pattern" : "Recent-week average"} selected · lower MAE across ${scores.count} chronologically held-out days. RMSE: ${formatNumber(forecastModel === "weekday" ? scores.weekday.rmse : scores.recent.rmse)} kWh.`
    : "Add at least 10 daily readings to compare forecasts. Until then, the recent-week mean is an exploratory baseline.";
  $("estimate-footnote").textContent =
    `Solar is estimated as array kW × peak sun hours × ${result.settings.efficiency}% system efficiency. Grid import assumes direct solar use only; battery discharge is excluded because state of charge and schedule are unknown. Emissions use your entered grid factor.`;
  $("analysis-stamp").textContent = `Updated ${new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · ${profiles[activeProfile].label}`;
  $("agent-state-text").textContent = "AGENT READY";
  $("agent-state").classList.remove("needs-input");
  $("agent-state").setAttribute("aria-label", "Agent ready");
}

function renderHistory(history, trend) {
  const recent = history.slice(-14);
  drawChart(recent);

  const table = $("history-table");
  table.replaceChildren();
  for (const row of history.slice(-7).reverse()) {
    const tr = document.createElement("tr");
    const date = document.createElement("td");
    const consumption = document.createElement("td");
    const solar = document.createElement("td");
    date.textContent = new Date(`${row.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    consumption.textContent = `${formatNumber(row.consumption)} kWh`;
    solar.textContent = `${formatNumber(row.solar)} kWh`;
    tr.append(date, consumption, solar);
    table.append(tr);
  }

  $("trend-label").textContent = trend === null
    ? "Trend — need 14 days"
    : `7-day demand ${trend > 1 ? "↑" : trend < -1 ? "↓" : "→"} ${Math.abs(trend).toFixed(1)}% vs prior week`;
}

function drawChart(rows) {
  const canvas = $("history-chart");
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(300, bounds.width || 700);
  const height = 250;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const pad = { top: 16, right: 12, bottom: 34, left: 48 };
  const chartWidth = width - pad.left - pad.right;
  const chartHeight = height - pad.top - pad.bottom;
  const maxValue = Math.max(1, ...rows.flatMap((row) => [row.consumption, row.solar])) * 1.12;
  const gridColor = "#e8eeea";
  context.font = "11px Segoe UI, sans-serif";
  context.lineWidth = 1;
  context.textAlign = "right";
  context.textBaseline = "middle";

  for (let tick = 0; tick <= 4; tick++) {
    const value = (maxValue * tick) / 4;
    const y = pad.top + chartHeight - (chartHeight * tick) / 4;
    context.strokeStyle = gridColor;
    context.beginPath();
    context.moveTo(pad.left, y);
    context.lineTo(width - pad.right, y);
    context.stroke();
    context.fillStyle = "#81908a";
    context.fillText(formatNumber(value), pad.left - 8, y);
  }

  const groupWidth = chartWidth / Math.max(1, rows.length);
  const barWidth = Math.min(13, groupWidth * 0.32);
  rows.forEach((row, index) => {
    const center = pad.left + groupWidth * (index + 0.5);
    const demandHeight = (row.consumption / maxValue) * chartHeight;
    const solarHeight = (row.solar / maxValue) * chartHeight;
    context.fillStyle = "#223a35";
    context.beginPath();
    context.roundRect(center - barWidth - 2, pad.top + chartHeight - demandHeight, barWidth, demandHeight, 3);
    context.fill();
    context.fillStyle = "#e6ae4b";
    context.beginPath();
    context.roundRect(center + 2, pad.top + chartHeight - solarHeight, barWidth, solarHeight, 3);
    context.fill();

    if (index % Math.max(1, Math.ceil(rows.length / 7)) === 0 || index === rows.length - 1) {
      context.fillStyle = "#81908a";
      context.textAlign = "center";
      context.textBaseline = "top";
      context.fillText(row.date.slice(5), center, pad.top + chartHeight + 10);
    }
  });
}

function appendRecommendation(list, title, detail, tag) {
  const item = document.createElement("li");
  const marker = document.createElement("span");
  const content = document.createElement("span");
  const heading = document.createElement("strong");
  const description = document.createElement("span");
  const label = document.createElement("small");
  marker.className = "recommendation-marker";
  marker.setAttribute("aria-hidden", "true");
  content.className = "recommendation-content";
  heading.textContent = title;
  description.textContent = detail;
  label.className = "recommendation-tag";
  label.textContent = tag;
  content.append(heading, description, label);
  item.append(marker, content);
  list.append(item);
}

function renderRecommendations(result) {
  const list = $("recommendation-list");
  list.replaceChildren();
  $("agent-intro").textContent = `Here is the ${profiles[result.profile].label.toLowerCase()} plan based on ${result.history.length} observed daily readings and your current system inputs.`;

  $("agent-summary").replaceChildren();
  const summaryValue = document.createElement("strong");
  const summaryLabel = document.createElement("span");
  summaryValue.textContent = `${formatNumber(result.carbonAvoided)} kg`;
  summaryLabel.textContent = "potential grid emissions avoided tomorrow";
  const fitBadge = document.createElement("small");
  fitBadge.textContent = result.confidence;
  $("agent-summary").append(summaryValue, summaryLabel, fitBadge);
  for (const recommendation of result.recommendations) {
    appendRecommendation(list, recommendation.title, recommendation.detail, recommendation.tag);
  }
}

function parseIsoDate(value) {
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(trimmed);
  if (!match) return null;
  if (trimmed.length > 10 && !Number.isFinite(Date.parse(trimmed))) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(year, month - 1, day, 12);
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseCsvRow(line) {
  const cells = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      cells.push(value.trim());
      value = "";
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  cells.push(value.trim());
  return cells;
}

function parseHistoryCsv(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) throw new Error("CSV needs a header row and at least one data row.");
  if (lines.length > 50_001) throw new Error("CSV is limited to 50,000 readings at a time.");

  const headers = parseCsvRow(lines[0]).map((header) => header.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const timestampIndex = headers.indexOf("timestamp");
  const consumptionIndex = headers.indexOf("consumption_kwh");
  const solarIndex = headers.indexOf("solar_generation_kwh");
  if (timestampIndex < 0 || consumptionIndex < 0) {
    throw new Error("Required CSV columns: timestamp, consumption_kwh. solar_generation_kwh is optional.");
  }

  const totalsByDay = new Map();
  const errors = [];
  let hasCompleteSolarColumn = solarIndex >= 0;
  for (let lineIndex = 1; lineIndex < lines.length; lineIndex++) {
    let cells;
    try {
      cells = parseCsvRow(lines[lineIndex]);
    } catch (error) {
      errors.push(`Line ${lineIndex + 1}: ${error.message}`);
      continue;
    }

    const date = parseIsoDate(cells[timestampIndex] ?? "");
    const consumptionRaw = cells[consumptionIndex] ?? "";
    if (solarIndex >= 0 && (cells[solarIndex] ?? "").trim() === "") hasCompleteSolarColumn = false;
    const consumption = Number(cells[consumptionIndex]);
    const solarRaw = solarIndex >= 0 ? (cells[solarIndex] ?? "") : "";
    const solar = solarRaw.trim() === "" ? 0 : Number(solarRaw);
    if (!date) {
      errors.push(`Line ${lineIndex + 1}: timestamp must use an ISO date (YYYY-MM-DD) or ISO datetime.`);
    } else if (date > localDateKey(new Date())) {
      errors.push(`Line ${lineIndex + 1}: historical readings cannot be dated in the future.`);
    } else if (consumptionRaw.trim() === "" || !Number.isFinite(consumption) || consumption < 0) {
      errors.push(`Line ${lineIndex + 1}: consumption_kwh must be a non-negative number.`);
    } else if (!Number.isFinite(solar) || solar < 0) {
      errors.push(`Line ${lineIndex + 1}: solar_generation_kwh must be a non-negative number.`);
    } else {
      const current = totalsByDay.get(date) ?? { date, consumption: 0, solar: 0 };
      current.consumption += consumption;
      current.solar += solar;
      totalsByDay.set(date, current);
    }
  }

  if (errors.length) {
    const sample = errors.slice(0, 4).join(" ");
    const rest = errors.length > 4 ? ` And ${errors.length - 4} more issue(s).` : "";
    throw new Error(`${errors.length} invalid row(s). ${sample}${rest}`);
  }
  if (!totalsByDay.size) throw new Error("No usable readings were found in the CSV.");

  return {
    rows: [...totalsByDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    includesSolar: hasCompleteSolarColumn,
  };
}

function replaceHistory(rows, source, includesSolar) {
  profiles[activeProfile].history = rows.sort((a, b) => a.date.localeCompare(b.date));
  profiles[activeProfile].source = source;
  profiles[activeProfile].hasSolarHistory = includesSolar;
  setDataMessage(`${source} · ${rows.length} observed day${rows.length === 1 ? "" : "s"} for ${profiles[activeProfile].label.toLowerCase()}.`);
  analyze();
}

function handleFile(file) {
  if (!file) return;
  setInputError("");
  if (file.size > 5 * 1024 * 1024) {
    setInputError("Choose a CSV smaller than 5 MB.");
    $("history-file").value = "";
    return;
  }

  file.text().then((text) => {
    const parsed = parseHistoryCsv(text);
    replaceHistory(parsed.rows, file.name, parsed.includesSolar);
  }).catch((error) => {
    setInputError(`Could not import CSV: ${error.message}`);
  }).finally(() => {
    $("history-file").value = "";
  });
}

function addManualReading(event) {
  event.preventDefault();
  setInputError("");
  const date = $("reading-date").value;
  const consumption = Number($("reading-consumption").value);
  const solar = Number($("reading-solar").value);
  if (!parseIsoDate(date)) {
    setInputError("Choose a valid date for this reading.");
    return;
  }
  if (new Date(`${date}T12:00:00`) > new Date(new Date().setHours(23, 59, 59, 999))) {
    setInputError("Historical readings cannot be dated in the future.");
    return;
  }
  if (!Number.isFinite(consumption) || consumption < 0 || !Number.isFinite(solar) || solar < 0) {
    setInputError("Consumption and solar readings must be non-negative numbers.");
    return;
  }

  const history = profiles[activeProfile].history.filter((row) => row.date !== date);
  history.push({ date, consumption, solar });
  replaceHistory(history, "Local history updated", profiles[activeProfile].hasSolarHistory);
  $("manual-entry").reset();
  $("reading-date").value = localDateKey(new Date());
  $("reading-solar").value = "0";
}

function downloadTemplate() {
  const contents = [
    "timestamp,consumption_kwh,solar_generation_kwh",
    "2026-01-01T00:00:00,12.5,0",
    "2026-01-01T01:00:00,11.8,0",
    "2026-01-01T12:00:00,15.2,4.6",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([contents], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "solara-history-template.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function loadSample() {
  profiles[activeProfile].history = createDemoHistory(activeProfile);
  profiles[activeProfile].source = "Synthetic demo";
  profiles[activeProfile].hasSolarHistory = true;
  setDataMessage(`Synthetic demo · 28 daily readings for ${profiles[activeProfile].label.toLowerCase()}. Values are illustrative, not meter data.`);
  setInputError("");
  analyze();
}

for (const [key, id] of Object.entries(settingsIds)) {
  $(id).value = profileDefaults.datacenter[key];
  $(id).addEventListener("change", () => {
    saveActiveSettings();
    analyze();
  });
}

$("profile-datacenter").addEventListener("click", () => showProfile("datacenter"));
$("profile-home").addEventListener("click", () => showProfile("home"));
$("history-file").addEventListener("change", (event) => handleFile(event.target.files[0]));
$("manual-entry").addEventListener("submit", addManualReading);
$("load-sample").addEventListener("click", loadSample);
$("download-template").addEventListener("click", downloadTemplate);
$("reading-date").value = localDateKey(new Date());
setDataMessage("Synthetic demo · 28 daily readings for data centre. Values are illustrative, not meter data.");
analyze();
window.addEventListener("resize", () => drawChart(profiles[activeProfile].history.slice(-14)));
