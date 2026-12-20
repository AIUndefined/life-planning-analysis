import csv
import io
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from app import app
from log_history import PAGE_SIZE


class LogHistoryTests(unittest.TestCase):
    def setUp(self):
        self.directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(app.config, HISTORY_DIR=self.directory))
        self.client = app.test_client()

    def write(self, name, rows, categories=("HOUSE",)):
        with (self.directory / name).open("w", encoding="utf-8-sig", newline="") as file:
            writer = csv.writer(file)
            writer.writerow(["Date", "TimeStamp", *categories])
            writer.writerows(rows)

    def search(self, **params):
        response = self.client.get("/api/history", query_string=params)
        self.assertEqual(response.status_code, 200)
        return response.get_json()

    def test_search_overlapping_files_and_read_full_note(self):
        note = "First paragraph, with a comma.\n\n最後一段有關 DMA"
        row = ("11/21/2026", "11:00 PM - 01:00 AM", "掃除", note)
        self.write("midweek.csv", [row, row], ("HOUSE", "TOEIC/TOFEL"))
        self.write("full.csv", [
            (*row[:2], note, "掃除"),
            (*row[:2], "Different notes", "掃除"),
            ("2026-11-29", "10:00 - 11:00", "Later week", ""),
            ("2026-11-30", "10:00 - 11:00", "", ""),
        ], ("TOEIC/TOEFL", "HOUSE"))

        all_entries = self.search()
        self.assertEqual(all_entries["total"], 4)
        self.assertEqual(all_entries["entries"][0]["date"], "2026-11-29")
        matches = self.search(q="  dma   FULL.CSV ", category="TOEIC/TOEFL")
        self.assertEqual(matches["total"], 1)
        entry = matches["entries"][0]
        self.assertEqual(entry["sources"], ["full.csv", "midweek.csv"])
        self.assertEqual((entry["date"], entry["end_date"]), ("2026-11-21", "2026-11-22"))
        self.assertIn({"category": "TOEIC/TOEFL", "text": note}, entry["note_sections"])
        self.assertEqual(self.search(q="最後一段")["total"], 2)
        self.assertEqual(self.search(q="2026-11-21", category="FINANCE")["total"], 0)

    def test_page_order_and_boundary(self):
        start = date(2026, 1, 1)
        self.write("archive.CSV", [
            (start + timedelta(days=i), "09:00 - 10:00", f"Day {i}") for i in range(PAGE_SIZE + 2)
        ])
        first = self.search()
        last = self.search(page=999)
        self.assertEqual((len(first["entries"]), last["page"], len(last["entries"])), (PAGE_SIZE, 2, 2))
        self.assertEqual(self.search(page=-1), first)
        dates = [e["date"] for e in first["entries"] + last["entries"]]
        self.assertEqual(dates, sorted(set(dates), reverse=True))
        self.assertEqual(dates[-1], start.isoformat())

    def test_calendar_dates_follow_filters_before_pagination(self):
        self.write("2024-02-29.csv", [
            ("2024-02-29", "23:30 - 00:30", "Review the draft", ""),
            ("2024-03-01", "08:00 - 09:00", "", "Review the budget for 2024-02-29"),
            *(("2024-03-01", "10:00 - 11:00", "Review the plan", "") for _ in range(PAGE_SIZE + 1)),
        ], ("HOUSE", "FINANCE"))
        leap_day = self.search(date="2024-02-29", q="review", category="HOUSE", page=2)
        self.assertEqual((leap_day["total"], leap_day["page"]), (1, 1))
        self.assertEqual(leap_day["entries"][0]["date"], "2024-02-29")
        self.assertEqual(leap_day["calendar"], {
            "months": ["2024-03", "2024-02"], "days": {"2024-02-29": 1, "2024-03-01": PAGE_SIZE + 1},
        })
        self.assertEqual(self.search(date="2024-02-29", category="FINANCE")["total"], 0)
        march = self.search(date="2024-03-01", q="plan", page=2)
        self.assertEqual(len(march["entries"]), 1)
        self.assertEqual(march["calendar"]["days"], {"2024-03-01": PAGE_SIZE + 1})
        self.assertEqual(self.search(date="2024-02-28")["entries"], [])
        morning = self.search(date="2024-03-01")["entries"]
        self.assertEqual([entry["start"] for entry in morning], ["08:00"] + ["10:00"] * (PAGE_SIZE - 1))

    def test_directory_changes_and_invalid_files(self):
        self.assertEqual(self.client.get("/history").status_code, 200)
        self.assertEqual(self.search()["total"], 0)

        self.write("log.csv", [("2026-11-29", "08:30 - 09:00", "Original")])
        (self.directory / "broken.csv").write_text("Not a time log", encoding="utf-8")
        (self.directory / "notes.txt").write_text("Not an archive", encoding="utf-8")
        (self.directory / "alias.csv").symlink_to(self.directory / "log.csv")
        self.assertEqual(self.search(q="original")["skipped_files"], ["broken.csv"])
        self.assertEqual(self.search()["entries"][0]["sources"], ["log.csv"])
        self.write("log.csv", [("2026-11-29", "08:30 - 09:00", "Updated")])
        self.assertEqual(self.search(q="Original")["total"], 0)
        self.assertEqual(self.search(q="updated")["total"], 1)
        (self.directory / "log.csv").unlink()
        self.assertEqual(self.search()["total"], 0)

    def test_archive_week_review_reuses_period_and_deduplication(self):
        shared = ("2026-11-29", "09:00 - 11:00", "Make a plan", "Check budget")
        self.write("midweek.csv", [shared], ("HOUSE", "FINANCE"))
        self.write("full.csv", [
            shared, ("2026-12-05", "23:30 - 00:30", "Close the week", ""),
            ("2026-12-12", "09:00 - 10:00", "Saturday only", ""),
        ], ("HOUSE", "FINANCE"))
        self.assertEqual(self.client.get("/api/history/weeks").json["weeks"], [
            {"start": "2026-12-06", "midweek": False}, {"start": "2026-11-29", "midweek": True},
        ])
        path = "/api/history/weeks/2026-11-29"
        full = self.client.get(path + "/week").json
        midweek = self.client.get(path + "/midweek").json
        self.assertEqual((full["total_minutes"], full["entry_count"]), (150, 2))
        self.assertEqual((midweek["total_minutes"], midweek["entry_count"]), (120, 1))
        self.assertEqual(midweek["entries"][0]["allocated_minutes"], 60)
        self.assertEqual(midweek["entries"][0]["note_sections"][0]["text"], "Make a plan")
        download = self.client.get(path + "/week?download=1")
        self.assertIn("archive-2026-11-29-week-summary.csv", download.headers["Content-Disposition"])
        self.assertNotIn(b"Make a plan", download.data)
        self.assertEqual(self.client.get("/api/history/weeks/invalid/week").status_code, 404)
        self.assertEqual(self.client.get("/api/history/weeks/2026-12-06/midweek").status_code, 400)

    def test_history_summary_uses_all_matching_rows_and_allocated_hours(self):
        self.write("archive.csv", [
            *(("2026-11-29", "09:00 - 11:00", f"Review topic {i}", "Private detail")
              for i in range(PAGE_SIZE + 2)),
            ("2026-11-30", "09:00 - 10:00", "Review other day", ""),
        ], ("HOUSE", "=1+1"))
        response = self.client.get("/api/history/summary", query_string={
            "q": "review", "category": "=1+1", "date": "2026-11-29", "page": 2,
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertIn("attachment", response.headers["Content-Disposition"])
        rows = list(csv.DictReader(io.StringIO(response.data.decode("utf-8-sig"))))
        self.assertEqual([{k: rows[0][k] for k in ("Category", "Hours", "Share (%)", "Entries", "First date", "Last date")}], [{"Category": "'=1+1", "Hours": "22.0000", "Share (%)": "100.0000",
                                 "Entries": "22", "First date": "2026-11-29", "Last date": "2026-11-29"}])
        self.assertEqual([(row["Month"], row["Top category"], row["Hours"], row["Entries"])
                          for row in rows if row["Scope"] == "Monthly highlight"],
                         [("2026-11", "'=1+1", "22.0000", "22")])
        self.write("december.csv", [("2026-12-01", "09:00 - 12:00", "Review plans")])
        all_rows = list(csv.DictReader(io.StringIO(
            self.client.get("/api/history/summary", query_string={"q": "review"}).data.decode("utf-8-sig"))))
        self.assertEqual([(row["Month"], row["Hours"], row["Entries"]) for row in all_rows
                          if row["Scope"] == "Monthly highlight"],
                         [("2026-12", "3.0000", "1"), ("2026-11", "45.0000", "23")])
        self.assertNotIn(b"Private detail", response.data)
