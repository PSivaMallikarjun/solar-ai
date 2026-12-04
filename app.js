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

function clearForecast() {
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
  $("agent-intro").textContent = "Correct the highlighted site inputs to run the forecast.";
  $("agent-summary").replaceChildren();
  $("recommendation-list").replaceChildren();
  $("model-selection").textContent = "Correct the highlighted site inputs to run the forecast.";
  $("estimate-footnote").textContent = "Forecast paused until site inputs are valid.";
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

function mean(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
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

function averageForecast(history) {
  return mean(history.slice(-7).map((row) => row.consumption));
}

function weekdayForecast(history, targetDate) {
  const weekday = new Date(`${targetDate}T12:00:00`).getDay();
  const matches = history
    .filter((row) => new Date(`${row.date}T12:00:00`).getDay() === weekday)
    .slice(-4)
    .map((row) => row.consumption);
  return matches.length ? mean(matches) : averageForecast(history);
}

function calculateError(predictions) {
  if (!predictions.length) return null;
  const absoluteErrors = predictions.map(({ actual, forecast }) => Math.abs(actual - forecast));
  const squaredErrors = predictions.map(({ actual, forecast }) => (actual - forecast) ** 2);
  return {
    mae: mean(absoluteErrors),
    rmse: Math.sqrt(mean(squaredErrors)),
  };
}

function backtest(history) {
  if (history.length < 10) return null;

  const holdoutCount = Math.min(7, Math.max(3, Math.ceil(history.length * 0.2)));
  const firstHoldout = Math.max(7, history.length - holdoutCount);
  const recentPredictions = [];
  const weekdayPredictions = [];

  for (let index = firstHoldout; index < history.length; index++) {
    const observedHistory = history.slice(0, index);
    const target = history[index];
    recentPredictions.push({
      actual: target.consumption,
      forecast: averageForecast(observedHistory),
    });
    weekdayPredictions.push({
      actual: target.consumption,
      forecast: weekdayForecast(observedHistory, target.date),
    });
  }

  return {
    count: recentPredictions.length,
    recent: calculateError(recentPredictions),
    weekday: calculateError(weekdayPredictions),
  };
}

function selectForecastModel(scores) {
  if (!scores) return "recent";
  return scores.weekday.mae < scores.recent.mae ? "weekday" : "recent";
}

function nextDateKey(dateKey) {
  const date = new Date(`${dateKey}T12:00:00`);
  date.setDate(date.getDate() + 1);
  return localDateKey(date);
}

function findDemandTrend(history) {
  if (history.length < 14) return null;
  const previous = mean(history.slice(-14, -7).map((row) => row.consumption));
  const recent = mean(history.slice(-7).map((row) => row.consumption));
  if (previous === 0) return null;
  return ((recent - previous) / previous) * 100;
}

function analyze() {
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
  const scores = backtest(history);
  const forecastModel = selectForecastModel(scores);
  const forecastDate = nextDateKey(localDateKey(new Date()));
  const demand = forecastModel === "weekday"
    ? weekdayForecast(history, forecastDate)
    : averageForecast(history);
  const solar = settings.capacity * settings.sunHours * (settings.efficiency / 100);
  const directSolar = Math.min(demand, solar);
  const gridImport = Math.max(0, demand - directSolar);
  const surplus = Math.max(0, solar - directSolar);
  const carbonAvoided = directSolar * settings.intensity;
  const emissions = gridImport * settings.intensity;
  const costAvoided = directSolar * settings.price;
  const coverage = demand > 0 ? (directSolar / demand) * 100 : 0;

  renderMetrics({
    history,
    scores,
    forecastModel,
    forecastDate,
    demand,
    solar,
    directSolar,
    gridImport,
    surplus,
    carbonAvoided,
    emissions,
    costAvoided,
    coverage,
    settings,
  });
  renderHistory(history);
  renderRecommendations({
    history,
    scores,
    demand,
    solar,
    directSolar,
    gridImport,
    surplus,
    carbonAvoided,
    costAvoided,
    coverage,
    settings,
  });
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

function renderHistory(history) {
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

  const trend = findDemandTrend(history);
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
  const {
    history, scores, demand, solar, directSolar, gridImport, surplus,
    carbonAvoided, costAvoided, coverage, settings,
  } = result;
  const list = $("recommendation-list");
  list.replaceChildren();
  $("agent-intro").textContent = `Here is the ${profiles[activeProfile].label.toLowerCase()} plan based on ${history.length} observed daily readings and your current system inputs.`;

  $("agent-summary").replaceChildren();
  const confidence = scores
    ? (scores[selectForecastModel(scores)].mae / Math.max(1, demand)) <= 0.08
      ? "Higher fit"
      : (scores[selectForecastModel(scores)].mae / Math.max(1, demand)) <= 0.2
        ? "Moderate fit"
        : "Low fit"
    : "Early estimate";
  const summaryValue = document.createElement("strong");
  const summaryLabel = document.createElement("span");
  summaryValue.textContent = `${formatNumber(carbonAvoided)} kg`;
  summaryLabel.textContent = "potential grid emissions avoided tomorrow";
  const fitBadge = document.createElement("small");
  fitBadge.textContent = confidence;
  $("agent-summary").append(summaryValue, summaryLabel, fitBadge);

  if (surplus > 0) {
    appendRecommendation(
      list,
      "Use the solar window",
      `The estimate leaves ${formatNumber(surplus)} kWh after direct load coverage. Shift flexible compute, cooling, or household appliances into the sunniest hours.`,
      "SUPPLY",
    );
  } else if (coverage >= 45) {
    appendRecommendation(
      list,
      "Align flexible demand with daylight",
      `Solar could directly cover about ${formatNumber(coverage)}% of tomorrow's demand. Consider scheduling deferrable workloads or appliances around peak production.`,
      "SCHEDULING",
    );
  } else {
    appendRecommendation(
      list,
      "Plan for the grid gap",
      `Around ${formatNumber(gridImport)} kWh may still come from the grid. Review critical-load backup plans and move flexible use toward the solar window where practical.`,
      "RELIABILITY",
    );
  }

  if (carbonAvoided > 0) {
    appendRecommendation(
      list,
      "Capture the carbon benefit",
      `Directly used solar could avoid roughly ${formatNumber(carbonAvoided)} kg CO₂e and ${formatPrecise(costAvoided)} tariff units at the grid factor and price you entered.`,
      "EMISSIONS",
    );
  } else {
    appendRecommendation(
      list,
      "Review the grid factor",
      "The entered emissions factor is zero, so this estimate shows no avoided grid emissions. Confirm the factor with your local electricity provider.",
      "DATA CHECK",
    );
  }

  const trend = findDemandTrend(history);
  if (trend !== null && trend > 8) {
    appendRecommendation(
      list,
      "Investigate rising demand",
      `The latest seven observed days average ${trend.toFixed(1)}% above the preceding seven. Check recent workload, cooling, or occupancy changes before scaling supply.`,
      "DEMAND",
    );
  } else if (trend !== null && trend < -8) {
    appendRecommendation(
      list,
      "Keep the lower-load pattern",
      `Recent demand is down ${Math.abs(trend).toFixed(1)}% against the previous week. Identify the operational changes behind the reduction.`,
      "DEMAND",
    );
  }

  if (settings.battery > 0 && surplus > 0) {
    const storageOpportunity = Math.min(settings.battery, surplus);
    appendRecommendation(
      list,
      "Check storage charge headroom",
      `Up to ${formatNumber(storageOpportunity)} kWh of the forecast surplus could fit within the entered battery capacity. Actual charging depends on state of charge, power limits, and controls.`,
      "STORAGE",
    );
  } else if (settings.battery > 0) {
    appendRecommendation(
      list,
      "Battery contribution is not counted",
      "The grid estimate excludes battery discharge because current state of charge and dispatch schedule were not provided.",
      "STORAGE",
    );
  }

  const span = (new Date(`${history[history.length - 1].date}T12:00:00`) - new Date(`${history[0].date}T12:00:00`)) / 86_400_000 + 1;
  if (span > history.length) {
    appendRecommendation(
      list,
      "Some days have no readings",
      `${span - history.length} calendar day(s) are missing. The forecast uses observed dates only; missing days are not filled or treated as zero.`,
      "DATA QUALITY",
    );
  }

  if (!profiles[activeProfile].hasSolarHistory) {
    appendRecommendation(
      list,
      "Add measured solar output",
      "Your CSV did not include solar_generation_kwh. Historical solar is shown as zero; the next-day supply estimate uses array size and sun-hours instead.",
      "DATA QUALITY",
    );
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
