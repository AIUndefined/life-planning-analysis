"""CSV backup round trips, append semantics, and failed-import isolation."""
import csv
import io
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from app import app
from calendar_backup import FIELDS, LEGACY_FIELDS, VERSION_2_FIELDS, export_backup, parse_backup
from calendar_tasks import validate


class CalendarBackupTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.previous = app.config["SHARED_DB"]
        app.config["SHARED_DB"] = Path(self.folder.name) / "source.sqlite3"
        self.client = app.test_client()
        task = self.client.post("/api/calendar/tasks", json={"title": "繁體中文，C++", "category": "TRAINING/CODING",
                               "summary": '  任務總覽，"quoted"\r\nSecond line  ',
                               "expectedWeeks": 2, "startDate": "2026-10-11", "targetEndDate": "2026-11-01"}).json["task"]
        for week, description in ((1, 'Line one, "quoted"\n第二行'), (2, "'literal apostrophe\r\nRetained week")):
            task = self.client.patch(f'/api/calendar/tasks/{task["id"]}', json={"revision": task["revision"],
                                     "milestone": {"week": week, "description": description,
                                                   "summary": '  繁體中文，"摘要"\r\n第二行  ' if week == 1 else '=SUM(1,2)\nRetained summary',
                                                   "completed": True}}).json["task"]
        self.client.patch(f'/api/calendar/tasks/{task["id"]}', json={"revision": task["revision"], "expectedWeeks": 1})
        self.client.post("/api/calendar/tasks", json={"title": "Another task", "category": "INDIVIDUAL-LIFE", "expectedWeeks": 1})
        self.original = self.client.get("/api/calendar/tasks").json["tasks"]

    def tearDown(self):
        app.config["SHARED_DB"] = self.previous
        self.folder.cleanup()

    def upload(self, content, filename="backup.csv"):
        response = self.client.post("/api/calendar/import", data={"file": (io.BytesIO(content), filename)})
        response.request.environ["wsgi.input"].close()
        return response

    def export(self):
        response = self.client.get("/api/calendar/backup")
        self.assertEqual(response.status_code, 200)
        self.assertIn("attachment", response.headers["Content-Disposition"])
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        return response.data

    def change_rows(self, content, change, fields=FIELDS):
        rows = list(csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline="")))
        change(rows)
        output = io.StringIO(newline="")
        writer = csv.DictWriter(output, fieldnames=fields)
        writer.writeheader(); writer.writerows(rows)
        return output.getvalue().encode("utf-8-sig")

    def test_round_trip_preserves_all_details_and_retained_weeks(self):
        content = self.export()
        self.assertTrue(content.startswith(b'\xef\xbb\xbf'))
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline=""))
        self.assertEqual(reader.fieldnames[reader.fieldnames.index("title") + 1], "taskSummary")
        self.assertTrue(all(row["backupVersion"] == "3" for row in reader))
        app.config["SHARED_DB"] = Path(self.folder.name) / "restored.sqlite3"
        result = self.upload(content).json
        self.assertEqual(result["importedCount"], 2)
        expected = [dict(task, revision=1) for task in self.original]
        self.assertEqual(result["tasks"], expected)
        self.assertEqual(self.client.get("/api/calendar/tasks").json["tasks"], expected)
        self.assertFalse(result["tasks"][0]["milestones"][1]["active"])
        self.assertEqual(result["tasks"][0]["milestones"][0]["summary"], '  繁體中文，"摘要"\r\n第二行  ')
        self.assertEqual(result["tasks"][0]["milestones"][1]["summary"], '=SUM(1,2)\nRetained summary')
        self.assertEqual(result["tasks"][0]["summary"], '  任務總覽，"quoted"\r\nSecond line  ')

    def test_append_and_repeat_import_keep_existing_tasks_unchanged(self):
        content = self.export()
        result = self.upload(content).json
        self.assertEqual(result["importedCount"], 2)
        self.assertEqual(result["tasks"][:2], self.original)
        self.assertEqual(len(result["tasks"]), 4)
        self.assertTrue(set(result["importedIds"]).isdisjoint(task["id"] for task in self.original))
        again = self.upload(content).json
        self.assertEqual(len(again["tasks"]), 6)
        self.assertEqual(len({task["id"] for task in again["tasks"]}), 6)
        self.assertEqual(again["tasks"][:2], self.original)

    def test_formula_escaping_is_lossless(self):
        for description in ("=1+1", "+cmd", "-1+1", "@SUM(1)", "  =1+1", "\t=1+1", "'=1+1", "''literal", "plain text"):
            with self.subTest(description=description):
                task = validate({"title": "=SUM(1,2)", "category": "TRAINING/CODING", "summary": description, "expectedWeeks": 1})
                task = validate({"milestone": {"week": 1, "description": description, "summary": description}}, task)
                content = export_backup([task])
                row = next(csv.DictReader(io.StringIO(content.decode("utf-8-sig"))))
                self.assertTrue(row["title"].startswith("'="))
                self.assertEqual(row["backupVersion"], "3")
                self.assertEqual(row["summary"], row["description"])
                self.assertEqual(row["taskSummary"], row["description"])
                self.assertEqual(parse_backup(content)[0], task)

    def test_malformed_backup_rejected_as_a_whole(self):
        content = self.export()
        bad = [b'\xff', b'Date,TimeStamp,HOUSE\n2026-10-11,08:00 - 09:00,Work\n',
               self.change_rows(content, lambda rows: rows[-1].update(completed="not-a-bool")),
               self.change_rows(content, lambda rows: rows[-1].update(expectedWeeks="0")),
               self.change_rows(content, lambda rows: rows[-1].update(expectedWeeks="9" * 5000)),
               self.change_rows(content, lambda rows: rows[-1].update(startDate="2026-02-30")),
               self.change_rows(content, lambda rows: rows[-1].update(category="Custom")),
               self.change_rows(content, lambda rows: rows[-1].update(description="x" * 4001)),
               self.change_rows(content, lambda rows: rows[-1].update(summary="x" * 4001)),
               self.change_rows(content, lambda rows: rows[1].update(summary="x" * 4001)),
               self.change_rows(content, lambda rows: rows[-1].update(taskSummary="x" * 4001)),
               self.change_rows(content, lambda rows: rows[1].update(taskSummary="Conflicting task summary")),
               self.change_rows(content, lambda rows: rows[-1].update(backupVersion="4")),
               self.change_rows(content, lambda rows: rows[-1].update(backupVersion="2")),
               self.change_rows(content, lambda rows: rows[-1].update(backupVersion="1")),
               self.change_rows(content, lambda rows: rows[-1].update(taskId="wrong")),
               self.change_rows(content, lambda rows: rows[1].update(title="Conflicting metadata")),
               self.change_rows(content, lambda rows: rows.append(dict(rows[0]))),
               self.change_rows(content, lambda rows: rows.pop(0))]
        for content in bad:
            with self.subTest(content=content[:80]):
                self.assertEqual(self.upload(content).status_code, 400)
                self.assertEqual(self.client.get("/api/calendar/tasks").json["tasks"], self.original)
        self.assertEqual(self.upload(self.export(), "backup.txt").status_code, 400)
        self.assertEqual(self.upload(b'x' * (5 * 1024 * 1024 + 1)).status_code, 413)

    def test_legacy_version_one_imports_empty_summaries_and_checks_schema_version(self):
        def legacy_rows(rows):
            for row in rows:
                row.pop("taskSummary")
                row.pop("summary")
                row["backupVersion"] = "1"
        legacy = self.change_rows(self.export(), legacy_rows, fields=LEGACY_FIELDS)
        mismatched = self.change_rows(legacy, lambda rows: rows[-1].update(backupVersion="2"), fields=LEGACY_FIELDS)
        self.assertEqual(self.upload(mismatched).status_code, 400)
        self.assertEqual(self.client.get("/api/calendar/tasks").json["tasks"], self.original)
        empty_legacy = self.change_rows(legacy, lambda rows: rows.clear(), fields=LEGACY_FIELDS)
        self.assertEqual(self.upload(empty_legacy).json["importedCount"], 0)
        app.config["SHARED_DB"] = Path(self.folder.name) / "legacy-restored.sqlite3"
        restored = self.upload(legacy).json["tasks"]
        expected = [dict(task, summary="", revision=1, milestones=[dict(m, summary="") for m in task["milestones"]])
                    for task in self.original]
        self.assertEqual(restored, expected)
        self.assertFalse(restored[0]["milestones"][1]["active"])

    def test_version_two_keeps_weekly_summaries_and_defaults_task_summary(self):
        def version_two_rows(rows):
            for row in rows:
                row.pop("taskSummary")
                row["backupVersion"] = "2"
        legacy = self.change_rows(self.export(), version_two_rows, fields=VERSION_2_FIELDS)
        mismatched = self.change_rows(legacy, lambda rows: rows[-1].update(backupVersion="3"), fields=VERSION_2_FIELDS)
        self.assertEqual(self.upload(mismatched).status_code, 400)
        self.assertEqual(self.client.get("/api/calendar/tasks").json["tasks"], self.original)
        empty = self.change_rows(legacy, lambda rows: rows.clear(), fields=VERSION_2_FIELDS)
        self.assertEqual(self.upload(empty).json["importedCount"], 0)
        app.config["SHARED_DB"] = Path(self.folder.name) / "version-two-restored.sqlite3"
        restored = self.upload(legacy).json["tasks"]
        self.assertEqual(restored, [dict(task, summary="", revision=1) for task in self.original])
        self.assertEqual(restored[0]["milestones"][1]["summary"], '=SUM(1,2)\nRetained summary')

    def test_write_failure_rolls_back_the_complete_import(self):
        content = self.change_rows(self.export(), lambda rows: rows[-1].update(title="Reject"))
        with closing(sqlite3.connect(app.config["SHARED_DB"])) as db:
            db.execute('''CREATE TRIGGER reject_backup BEFORE INSERT ON calendar_tasks
                WHEN NEW.data LIKE '%"title": "Reject"%'
                BEGIN SELECT RAISE(ABORT, 'Test failure'); END''')
            db.commit()
        self.assertEqual(self.upload(content).status_code, 503)
        self.assertEqual(self.client.get("/api/calendar/tasks").json["tasks"], self.original)

    def test_legacy_backup_target_is_recalculated(self):
        content = self.change_rows(self.export(), lambda rows: [row.update(targetEndDate="2026-10-01") for row in rows])
        result = self.upload(content).json
        restored = result["tasks"][-2:]
        self.assertEqual(restored[0]["targetEndDate"], "2026-10-17")
        self.assertIsNone(restored[1]["targetEndDate"])
        self.assertEqual(restored[0]["milestones"][1]["description"], self.original[0]["milestones"][1]["description"])

    def test_empty_backup_and_shared_time_logs_are_independent(self):
        empty = export_backup([])
        self.assertEqual(self.upload(empty).json["importedCount"], 0)
        self.assertEqual(self.client.get("/api/calendar/tasks").json["tasks"], self.original)
        log = b'Date,TimeStamp,HOUSE\n2026-10-11,08:00 - 09:00,Work\n'
        saved = self.client.post("/api/analyze", data={"share": "true", "file": (io.BytesIO(log), "log.csv")}).json
        self.upload(self.export())
        self.assertEqual(self.client.get("/api/shared/week").json, saved)


if __name__ == "__main__":
    unittest.main()
