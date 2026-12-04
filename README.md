# Solara — Solar Operations Agent

Solara is a local-first solar planning dashboard for data-centre operators and homeowners. It combines historical electricity use, an estimated solar supply outlook, grid-emissions estimates, and practical operating recommendations in a static browser app.

## Run it

Open `index.html` in a modern browser, or serve this folder with any static web server. There is no build step, account, API key, external JavaScript dependency, or backend. The app is designed to work offline after the page files are available.

The page starts with clearly labeled synthetic demo data for both site profiles. Switch between **Data centre** and **Home solar** to see different sample load shapes and configuration defaults. Use **Load synthetic demo** to reset the active profile's sample readings.

## Use your own history

Import a CSV with a header row and ISO timestamps:

```csv
timestamp,consumption_kwh,solar_generation_kwh
2026-01-01T00:00:00,12.5,0
2026-01-01T01:00:00,11.8,0
2026-01-01T12:00:00,15.2,4.6
```

`consumption_kwh` and `solar_generation_kwh` represent energy for each interval, not instantaneous kW. Rows are grouped by their timestamp's date and summed; `solar_generation_kwh` is optional. Invalid rows are reported instead of silently dropped. Missing dates are not interpolated or treated as zero. A CSV is processed locally in the browser and is not uploaded or saved by this app. Daily totals can also be added or corrected with the manual-entry form.

## What the agent estimates

- **Demand:** compares a recent-week mean with a weekday-pattern mean using walk-forward evaluation on the latest held-out observations. The lower-MAE method is selected. MAE and RMSE are displayed; with fewer than 10 observed days, the recent-week mean is shown as an early baseline without a model comparison.
- **Solar supply:** `array capacity (kW) × expected peak sun hours × system efficiency`.
- **Grid import:** forecast demand less direct solar used on site. Battery discharge is excluded because state of charge, power limits, and operating schedule are not entered.
- **Grid emissions avoided:** direct solar used on site multiplied by the user-entered grid carbon intensity. Exports are not counted as avoided emissions.
- **Cost opportunity:** directly used solar multiplied by the entered electricity price. The result is in the user's own tariff currency units.
- **Recommendations:** deterministic advice based on the chosen profile, forecast, solar headroom, recent demand trend, storage capacity, and data quality.

The historical forecast comparison is chronological: each held-out day is predicted using only earlier observations. These lightweight statistical baselines are transparent planning aids, not a trained general-purpose AI model and not a guarantee of future consumption or weather.

## Safety and scope

Solara is an advisory simulator. It does not connect to meters, a utility, batteries, data-centre controls, or household devices; it cannot dispatch power, guarantee uptime, calculate a utility bill, or replace a qualified energy professional. Emissions and cost depend on the factors entered by the user. Confirm operational, electrical, financial, and emissions decisions with appropriate local sources and qualified professionals.
