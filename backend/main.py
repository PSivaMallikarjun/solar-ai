from __future__ import annotations

from datetime import date, timedelta
from math import ceil, sqrt
from pathlib import Path
from statistics import mean
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"


class HistoryPoint(BaseModel):
    date: date
    consumption: float = Field(ge=0, allow_inf_nan=False)
    solar: float = Field(default=0, ge=0, allow_inf_nan=False)


class SiteSettings(BaseModel):
    capacity: float = Field(ge=0, le=1_000_000, allow_inf_nan=False)
    sunHours: float = Field(ge=0, le=15, allow_inf_nan=False)
    efficiency: float = Field(ge=1, le=100, allow_inf_nan=False)
    intensity: float = Field(ge=0, le=10, allow_inf_nan=False)
    battery: float = Field(ge=0, le=1_000_000, allow_inf_nan=False)
    price: float = Field(ge=0, le=1_000, allow_inf_nan=False)


class AnalysisRequest(BaseModel):
    profile: Literal["datacenter", "home"]
    history: list[HistoryPoint] = Field(min_length=1, max_length=50_000)
    settings: SiteSettings
    hasSolarHistory: bool = True


class ErrorMetrics(BaseModel):
    mae: float
    rmse: float


class ForecastScores(BaseModel):
    count: int
    recent: ErrorMetrics
    weekday: ErrorMetrics


class Recommendation(BaseModel):
    title: str
    detail: str
    tag: str


class AnalysisResponse(BaseModel):
    profile: Literal["datacenter", "home"]
    history: list[HistoryPoint]
    hasSolarHistory: bool
    settings: SiteSettings
    scores: ForecastScores | None
    forecastModel: Literal["recent", "weekday"]
    forecastDate: date
    demand: float
    solar: float
    directSolar: float
    gridImport: float
    surplus: float
    carbonAvoided: float
    emissions: float
    costAvoided: float
    coverage: float
    trendPct: float | None
    confidence: str
    recommendations: list[Recommendation]


def _average_forecast(history: list[HistoryPoint]) -> float:
    return mean(row.consumption for row in history[-7:])


def _weekday_forecast(history: list[HistoryPoint], target: date) -> float:
    matching = [row for row in history if row.date.weekday() == target.weekday()][-4:]
    return mean(row.consumption for row in matching) if matching else _average_forecast(history)


def _error_metrics(predictions: list[tuple[float, float]]) -> ErrorMetrics:
    absolute_errors = [abs(actual - forecast) for actual, forecast in predictions]
    squared_errors = [(actual - forecast) ** 2 for actual, forecast in predictions]
    return ErrorMetrics(
        mae=mean(absolute_errors),
        rmse=sqrt(mean(squared_errors)),
    )


def _backtest(history: list[HistoryPoint]) -> ForecastScores | None:
    if len(history) < 10:
        return None

    holdout_count = min(7, max(3, ceil(len(history) * 0.2)))
    first_holdout = max(7, len(history) - holdout_count)
    recent_predictions = []
    weekday_predictions = []

    for index in range(first_holdout, len(history)):
        observed = history[:index]
        target = history[index]
        recent_predictions.append((target.consumption, _average_forecast(observed)))
        weekday_predictions.append(
            (target.consumption, _weekday_forecast(observed, target.date))
        )

    return ForecastScores(
        count=len(recent_predictions),
        recent=_error_metrics(recent_predictions),
        weekday=_error_metrics(weekday_predictions),
    )


def _demand_trend(history: list[HistoryPoint]) -> float | None:
    if len(history) < 14:
        return None
    previous = mean(row.consumption for row in history[-14:-7])
    recent = mean(row.consumption for row in history[-7:])
    if previous == 0:
        return None
    return ((recent - previous) / previous) * 100


def build_analysis(request: AnalysisRequest, today: date | None = None) -> AnalysisResponse:
    current_day = today or date.today()
    totals: dict[date, HistoryPoint] = {}
    for row in request.history:
        if row.date > current_day:
            raise ValueError(f"Historical readings cannot be dated in the future: {row.date}.")
        existing = totals.get(row.date)
        if existing:
            existing.consumption += row.consumption
            existing.solar += row.solar
        else:
            totals[row.date] = HistoryPoint(
                date=row.date,
                consumption=row.consumption,
                solar=row.solar,
            )

    history = sorted(totals.values(), key=lambda row: row.date)
    scores = _backtest(history)
    forecast_model: Literal["recent", "weekday"] = (
        "weekday" if scores and scores.weekday.mae < scores.recent.mae else "recent"
    )
    forecast_date = current_day + timedelta(days=1)
    demand = (
        _weekday_forecast(history, forecast_date)
        if forecast_model == "weekday"
        else _average_forecast(history)
    )
    solar = (
        request.settings.capacity
        * request.settings.sunHours
        * (request.settings.efficiency / 100)
    )
    direct_solar = min(demand, solar)
    grid_import = max(0, demand - direct_solar)
    surplus = max(0, solar - direct_solar)
    carbon_avoided = direct_solar * request.settings.intensity
    emissions = grid_import * request.settings.intensity
    cost_avoided = direct_solar * request.settings.price
    coverage = (direct_solar / demand * 100) if demand > 0 else 0
    trend = _demand_trend(history)

    recommendations = _recommendations(
        request=request,
        history=history,
        direct_solar=direct_solar,
        grid_import=grid_import,
        surplus=surplus,
        carbon_avoided=carbon_avoided,
        cost_avoided=cost_avoided,
        coverage=coverage,
        trend=trend,
    )

    if scores is None:
        confidence = "Early estimate"
    else:
        selected_scores = scores.weekday if forecast_model == "weekday" else scores.recent
        relative_error = selected_scores.mae / max(1, demand)
        if relative_error <= 0.08:
            confidence = "Higher fit"
        elif relative_error <= 0.2:
            confidence = "Moderate fit"
        else:
            confidence = "Low fit"

    return AnalysisResponse(
        profile=request.profile,
        history=history,
        hasSolarHistory=request.hasSolarHistory,
        settings=request.settings,
        scores=scores,
        forecastModel=forecast_model,
        forecastDate=forecast_date,
        demand=demand,
        solar=solar,
        directSolar=direct_solar,
        gridImport=grid_import,
        surplus=surplus,
        carbonAvoided=carbon_avoided,
        emissions=emissions,
        costAvoided=cost_avoided,
        coverage=coverage,
        trendPct=trend,
        confidence=confidence,
        recommendations=recommendations,
    )


def _recommendations(
    *,
    request: AnalysisRequest,
    history: list[HistoryPoint],
    direct_solar: float,
    grid_import: float,
    surplus: float,
    carbon_avoided: float,
    cost_avoided: float,
    coverage: float,
    trend: float | None,
) -> list[Recommendation]:
    result: list[Recommendation] = []

    def add(title: str, detail: str, tag: str) -> None:
        result.append(Recommendation(title=title, detail=detail, tag=tag))

    if surplus > 0:
        add(
            "Use the solar window",
            f"The estimate leaves {surplus:,.1f} kWh after direct load coverage. Shift flexible compute, cooling, or household appliances into the sunniest hours.",
            "SUPPLY",
        )
    elif coverage >= 45:
        add(
            "Align flexible demand with daylight",
            f"Solar could directly cover about {coverage:,.1f}% of tomorrow's demand. Consider scheduling deferrable workloads or appliances around peak production.",
            "SCHEDULING",
        )
    else:
        add(
            "Plan for the grid gap",
            f"Around {grid_import:,.1f} kWh may still come from the grid. Review critical-load backup plans and move flexible use toward the solar window where practical.",
            "RELIABILITY",
        )

    if carbon_avoided > 0:
        add(
            "Capture the carbon benefit",
            f"Directly used solar could avoid roughly {carbon_avoided:,.1f} kg CO₂e and {cost_avoided:,.2f} tariff units at the grid factor and price you entered.",
            "EMISSIONS",
        )
    else:
        add(
            "Review the grid factor",
            "The entered emissions factor is zero, so this estimate shows no avoided grid emissions. Confirm the factor with your local electricity provider.",
            "DATA CHECK",
        )

    if trend is not None and trend > 8:
        add(
            "Investigate rising demand",
            f"The latest seven observed days average {trend:,.1f}% above the preceding seven. Check recent workload, cooling, or occupancy changes before scaling supply.",
            "DEMAND",
        )
    elif trend is not None and trend < -8:
        add(
            "Keep the lower-load pattern",
            f"Recent demand is down {abs(trend):,.1f}% against the previous week. Identify the operational changes behind the reduction.",
            "DEMAND",
        )

    if request.settings.battery > 0 and surplus > 0:
        storage = min(request.settings.battery, surplus)
        add(
            "Check storage charge headroom",
            f"Up to {storage:,.1f} kWh of the forecast surplus could fit within the entered battery capacity. Actual charging depends on state of charge, power limits, and controls.",
            "STORAGE",
        )
    elif request.settings.battery > 0:
        add(
            "Battery contribution is not counted",
            "The grid estimate excludes battery discharge because current state of charge and dispatch schedule were not provided.",
            "STORAGE",
        )

    span = (history[-1].date - history[0].date).days + 1
    if span > len(history):
        add(
            "Some days have no readings",
            f"{span - len(history)} calendar day(s) are missing. The forecast uses observed dates only; missing days are not filled or treated as zero.",
            "DATA QUALITY",
        )

    if not request.hasSolarHistory:
        add(
            "Add measured solar output",
            "Your CSV did not include solar_generation_kwh. Historical solar is shown as zero; the next-day supply estimate uses array size and sun-hours instead.",
            "DATA QUALITY",
        )

    return result


app = FastAPI(
    title="Solara Energy Planning API",
    description="Transparent demand forecasting and solar planning estimates.",
    version="1.0.0",
)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/analyze", response_model=AnalysisResponse)
def analyze(payload: AnalysisRequest) -> AnalysisResponse:
    try:
        return build_analysis(payload)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
