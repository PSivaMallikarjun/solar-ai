# Solara — Solar Operations Agent

Solara is a FastAPI-backed planning tool for homeowners and data-centre operators. Its Python API validates daily energy history, compares transparent demand baselines using chronological walk-forward evaluation, estimates solar/grid/emissions outcomes, and returns advisory recommendations. The browser dashboard displays the results.

## Run locally

From the repository root in PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn backend.main:app --reload
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Interactive API documentation is at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs), and the health check is `/api/health`.

Run the backend tests with:

```powershell
.\.venv\Scripts\python -m unittest discover -s backend\tests -v
```

## Data and privacy

The dashboard groups CSV interval readings into daily totals in the browser. Daily history and the current site settings are then sent to the FastAPI service hosting the app for analysis. When running locally, the service runs on your computer. When hosted remotely, data is sent to that host; only use a deployment you trust. Solara does not persist readings between page sessions.

CSV files need a header row with ISO timestamps:

```csv
timestamp,consumption_kwh,solar_generation_kwh
2026-01-01T00:00:00,12.5,0
2026-01-01T01:00:00,11.8,0
2026-01-01T12:00:00,15.2,4.6
```

`consumption_kwh` and `solar_generation_kwh` represent energy for each interval, not instantaneous kW. Solar generation is optional. Invalid readings and future-dated history are rejected; duplicate dates are combined by the API. Missing dates are not interpolated or treated as zero.

## What the backend estimates

- **Demand:** compares the mean of up to seven recent observations with a weekday-pattern baseline. If at least 10 daily observations exist, both are evaluated on chronological held-out days, and the lower-MAE baseline is selected. MAE and RMSE are returned. With fewer observations, the recent-week mean is an exploratory baseline.
- **Solar supply:** `array capacity (kW) × expected peak sun hours × system efficiency`.
- **Grid import:** forecast demand less direct solar used on site. Battery discharge is excluded because state of charge and operating schedule are not entered.
- **Grid emissions avoided:** direct solar use multiplied by the entered grid carbon intensity. Exports are not counted as avoided emissions.
- **Cost opportunity:** direct solar use multiplied by the entered electricity price, expressed in the user's tariff currency units.
- **Recommendations:** deterministic advisory guidance based on the forecast, solar headroom, recent demand trend, storage capacity, and data quality.

This is a transparent statistical planning agent, not a trained general-purpose AI model and not a guarantee of future consumption or weather.

## API

- `GET /api/health` — service status.
- `POST /api/analyze` — validate site settings and daily history, then return the demand forecast, energy balance, backtest metrics, trend, confidence label, and recommendations.
- `GET /docs` — interactive OpenAPI reference.

## Safety and scope

Solara is an advisory simulator. It does not connect to meters, a utility, batteries, data-centre controls, or household devices; it cannot dispatch power, guarantee uptime, calculate a utility bill, or replace a qualified energy professional. Emissions and cost depend on the factors entered by the user. Confirm operational, electrical, financial, and emissions decisions with appropriate local sources and qualified professionals.
