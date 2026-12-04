from datetime import date, timedelta
import unittest

from backend.main import AnalysisRequest, HistoryPoint, SiteSettings, build_analysis


class BuildAnalysisTests(unittest.TestCase):
    def setUp(self) -> None:
        today = date(2026, 12, 4)
        self.today = today
        self.history = [
            HistoryPoint(
                date=today - timedelta(days=offset),
                consumption=100,
                solar=20,
            )
            for offset in range(10, 0, -1)
        ]
        self.settings = SiteSettings(
            capacity=10,
            sunHours=5,
            efficiency=80,
            intensity=0.2,
            battery=0,
            price=0.1,
        )

    def request(self, history: list[HistoryPoint] | None = None) -> AnalysisRequest:
        return AnalysisRequest(
            profile="home",
            history=history or self.history,
            settings=self.settings,
        )

    def test_builds_forecast_and_energy_balance(self) -> None:
        result = build_analysis(self.request(), today=self.today)

        self.assertEqual(result.forecastDate, self.today + timedelta(days=1))
        self.assertEqual(result.demand, 100)
        self.assertEqual(result.solar, 40)
        self.assertEqual(result.directSolar, 40)
        self.assertEqual(result.gridImport, 60)
        self.assertAlmostEqual(result.carbonAvoided, 8)
        self.assertAlmostEqual(result.emissions, 12)
        self.assertIsNotNone(result.scores)

    def test_combines_duplicate_daily_rows(self) -> None:
        duplicate = HistoryPoint(
            date=self.history[-1].date,
            consumption=25,
            solar=5,
        )

        result = build_analysis(self.request(self.history + [duplicate]), today=self.today)

        self.assertEqual(len(result.history), len(self.history))
        self.assertEqual(result.history[-1].consumption, 125)
        self.assertEqual(result.history[-1].solar, 25)

    def test_rejects_future_history(self) -> None:
        future = HistoryPoint(
            date=self.today + timedelta(days=1),
            consumption=100,
            solar=0,
        )

        with self.assertRaisesRegex(ValueError, "future"):
            build_analysis(self.request(self.history + [future]), today=self.today)

    def test_short_history_uses_exploratory_baseline(self) -> None:
        result = build_analysis(self.request(self.history[-9:]), today=self.today)

        self.assertIsNone(result.scores)
        self.assertEqual(result.forecastModel, "recent")
        self.assertEqual(result.confidence, "Early estimate")


if __name__ == "__main__":
    unittest.main()
