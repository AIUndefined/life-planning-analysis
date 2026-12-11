"""Downloaded slots are not recorded work until the user fills an activity."""
import csv
import io
import unittest
from datetime import date, timedelta
from unittest.mock import patch

from app import app
from analysis import LogError, parse_csv
from calendar_tasks import TASK_CATEGORIES


class TemplateTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_templates_are_excel_ready_blank_and_sunday_based(self):
        for period, count in (("midweek", 4), ("week", 7)):
            with self.subTest(period=period):
                response = self.client.get(f"/api/template/{period}?start=2026-10-18")
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.data.startswith(b"\xef\xbb\xbf"))
                self.assertEqual(response.mimetype, "text/csv")
                self.assertEqual(response.headers["Cache-Control"], "no-store")
                self.assertIn(f"life-planning-2026-10-18-{period}-template.csv", response.headers["Content-Disposition"])
                reader = csv.DictReader(io.StringIO(response.data.decode("utf-8-sig"), newline=""))
                rows = list(reader)
                self.assertEqual(reader.fieldnames, ["Date", "Week", "TimeStamp", *TASK_CATEGORIES])
                self.assertEqual([row["Date"] for row in rows], [(date(2026, 10, 18) + timedelta(days=i)).isoformat() for i in range(count)])
                self.assertEqual(rows[0]["Week"], "Sun")
                self.assertEqual(rows[-1]["Week"], "Wed" if count == 4 else "Sat")
                self.assertTrue(all(row["TimeStamp"] == "08:30 AM - 09:30 AM" for row in rows))
                self.assertTrue(all(not row[category] for row in rows for category in TASK_CATEGORIES))
                with self.assertRaisesRegex(LogError, "No categorized time entries"):
                    parse_csv(response.data, period)

    def test_filled_templates_upload_with_chinese_multiline_notes(self):
        for period in ("midweek", "week"):
            with self.subTest(period=period):
                download = self.client.get(f"/api/template/{period}?start=2026-12-27")
                reader = csv.DictReader(io.StringIO(download.data.decode("utf-8-sig")))
                rows = list(reader)
                notes = "閱讀、練習, 整理\n完成一個小目標"
                rows[0]["INDIVIDUAL-LEARNING"] = notes
                rows[-1]["FAMILY"] = "家庭時間"
                output = io.StringIO(newline="")
                writer = csv.DictWriter(output, fieldnames=reader.fieldnames)
                writer.writeheader(); writer.writerows(rows)
                response = self.client.post("/api/analyze", data={"period": period, "file": (io.BytesIO(output.getvalue().encode("utf-8-sig")), "filled-template.csv")})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json["total_minutes"], 120)
                self.assertEqual(response.json["start_date"], "2026-12-27")
                self.assertEqual(len(response.json["entries"]), 2)
                self.assertEqual(response.json["entries"][0]["notes"], notes)
                self.assertEqual(response.json["end_date"], "2026-12-30" if period == "midweek" else "2027-01-02")

    def test_default_date_uses_taiwan_calendar(self):
        with patch("app.datetime") as clock:
            clock.now.return_value.date.return_value = date(2026, 10, 18)
            response = self.client.get("/api/template/week")
            self.assertEqual(clock.now.call_args.args[0].key, "Asia/Taipei")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"2026-10-18,Sun", response.data)

    def test_unknown_period_and_invalid_dates_are_rejected(self):
        self.assertEqual(self.client.get("/api/template/month").status_code, 400)
        for value in ("", "not-a-date", "20261018", "2026-02-30", "2026-10-19", "2026-10-21", "0001-01-01", "9999-12-31"):
            with self.subTest(value=value):
                self.assertEqual(self.client.get("/api/template/week", query_string={"start": value}).status_code, 400)
