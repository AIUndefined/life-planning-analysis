"""Core calendar transitions and independent-client persistence checks."""
from datetime import date
from contextlib import closing
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from app import app
from calendar_tasks import STATUSES, TASK_CATEGORIES, derived, list_tasks, validate


class CalendarLogicTests(unittest.TestCase):
    def test_status_and_completion_depend_only_on_planned_checkmarks(self):
        task = validate({"title": "Build project", "category": "INDIVIDUAL-LEARNING", "expectedWeeks": 3,
                         "startDate": "2020-01-01", "targetEndDate": "2020-01-02"})
        self.assertEqual((derived(task)["status"], derived(task)["completion"]), (STATUSES[0], 0))
        task = validate({"milestone": {"week": 1, "description": "First milestone", "completed": True}}, task)
        self.assertEqual((derived(task)["status"], derived(task)["completion"]), (STATUSES[1], 33.3))
        for week in (2, 3):
            task = validate({"milestone": {"week": week, "completed": True}}, task)
        self.assertEqual((derived(task)["status"], derived(task)["completion"]), (STATUSES[2], 100))
        task = validate({"milestone": {"week": 2, "completed": False}}, task)
        self.assertEqual((derived(task)["status"], derived(task)["completion"]), (STATUSES[1], 66.7))
        for week in (1, 3):
            task = validate({"milestone": {"week": week, "completed": False}}, task)
        self.assertEqual(derived(task)["status"], STATUSES[0])

    def test_overdue_uses_deadline_boundary_and_incomplete_weeks(self):
        task = validate({"title": "Deadline", "category": "INTERVIEW", "expectedWeeks": 1,
                         "startDate": "2026-10-01"})
        self.assertFalse(derived(task, date(2026, 10, 6))["overdue"])
        self.assertFalse(derived(task, date(2026, 10, 7))["overdue"])
        self.assertTrue(derived(task, date(2026, 10, 8))["overdue"])
        self.assertEqual(derived(task, date(2026, 10, 8))["status"], STATUSES[0])
        task = validate({"milestone": {"week": 1, "completed": True}}, task)
        self.assertFalse(derived(task, date(2026, 10, 8))["overdue"])
        task = validate({"milestone": {"week": 1, "completed": False}, "expectedWeeks": 2}, task)
        self.assertFalse(derived(task, date(2026, 10, 8))["overdue"])
        task = validate({"startDate": ""}, task)
        self.assertFalse(derived(task, date(2026, 10, 20))["overdue"])

    def test_week_resize_preserves_work_and_recalculates(self):
        task = validate({"title": "Flexible plan", "category": "TRAINING/CODING", "summary": "Task overview", "expectedWeeks": 2})
        for week in (1, 2):
            task = validate({"milestone": {"week": week, "description": f"Week {week}",
                                          "summary": f" Summary for week {week}\n", "completed": True}}, task)
        task = validate({"expectedWeeks": 1}, task)
        self.assertEqual(derived(task)["completion"], 100)
        self.assertFalse(derived(task)["milestones"][1]["active"])
        self.assertEqual(derived(task)["milestones"][1]["summary"], " Summary for week 2\n")
        task = validate({"expectedWeeks": 3}, task)
        self.assertEqual(derived(task)["completedWeeks"], 2)
        self.assertEqual(task["milestones"][1]["description"], "Week 2")
        self.assertEqual(task["milestones"][1]["summary"], " Summary for week 2\n")
        self.assertEqual(derived(task)["completion"], 66.7)
        self.assertFalse(task["milestones"][2]["completed"])
        self.assertEqual(task["milestones"][2]["summary"], "")
        self.assertEqual(task["summary"], "Task overview")

    def test_week_dates_follow_task_start_not_csv_week_boundaries(self):
        task = derived(validate({"title": "Dates", "category": "INTERVIEW", "expectedWeeks": 2, "startDate": "2026-10-11"}))
        self.assertEqual(task["milestones"][0]["startDate"], "2026-10-11")
        self.assertEqual(task["milestones"][0]["endDate"], "2026-10-17")
        self.assertEqual(task["milestones"][1]["startDate"], "2026-10-18")
        self.assertNotIn("startDate", derived(validate({"title": "No date", "category": "INTERVIEW"}))["milestones"][0])

    def test_target_end_date_tracks_start_weeks_and_clear(self):
        task = validate({"title": "Auto dates", "category": "TRAINING/CODING", "expectedWeeks": 4,
                         "startDate": "2026-10-11", "targetEndDate": "2026-10-12"})
        self.assertEqual(task["targetEndDate"], "2026-11-07")
        self.assertEqual(derived(task)["milestones"][-1]["endDate"], task["targetEndDate"])
        task = validate({"expectedWeeks": 1}, task)
        self.assertEqual(task["targetEndDate"], "2026-10-17")
        self.assertEqual(len(task["milestones"]), 4)
        task = validate({"startDate": "2028-02-26"}, task)
        self.assertEqual(task["targetEndDate"], "2028-03-03")
        task = validate({"startDate": "2026-12-29", "expectedWeeks": 2}, task)
        self.assertEqual(task["targetEndDate"], "2027-01-11")
        task = validate({"startDate": ""}, task)
        self.assertIsNone(task["targetEndDate"])
        # Existing records also present the derived value without a destructive migration.
        legacy = dict(task, startDate="2026-10-11", targetEndDate="2026-10-01")
        self.assertEqual(derived(legacy)["targetEndDate"], "2026-10-24")


class CalendarApiTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.previous = app.config["SHARED_DB"]
        app.config["SHARED_DB"] = Path(self.folder.name) / "shared.sqlite3"
        self.first, self.second = app.test_client(), app.test_client()
        self.task = self.first.post("/api/calendar/tasks", json={"title": "My task", "category": "TRAINING/CODING", "expectedWeeks": 2}).json["task"]

    def tearDown(self):
        app.config["SHARED_DB"] = self.previous
        self.folder.cleanup()

    def update(self, **changes):
        response = self.first.patch(f'/api/calendar/tasks/{self.task["id"]}', json=dict(changes, revision=self.task["revision"]))
        if response.status_code == 200:
            self.task = response.json["task"]
        return response

    def test_second_client_and_reopened_database_keep_latest(self):
        self.update(milestone={"week": 1, "description": "繁體中文\n<script>just data</script>", "completed": True})
        tasks = self.second.get("/api/calendar/tasks")
        self.assertEqual(tasks.json["tasks"][0], self.task)
        self.assertEqual(list_tasks(app.config["SHARED_DB"])[0], self.task)
        self.assertEqual(tasks.headers["Cache-Control"], "no-store")
        self.assertEqual(self.task["completion"], 50)
        self.assertEqual(self.update(title="Updated title", category="INDIVIDUAL-LEARNING", expectedWeeks=4).status_code, 200)
        self.assertEqual(self.task["completion"], 25)
        self.assertEqual(self.task["milestones"][0]["description"], "繁體中文\n<script>just data</script>")

    def test_stale_revision_rejected_without_overwriting(self):
        revision = self.task["revision"]
        self.update(milestone={"week": 1, "summary": "Latest summary", "completed": True})
        stale = self.second.patch(f'/api/calendar/tasks/{self.task["id"]}',
                                  json={"milestone": {"week": 1, "summary": "Stale summary"}, "revision": revision})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][0], self.task)

    def test_invalid_edits_do_not_change_source_of_truth(self):
        for payload in ({"expectedWeeks": 0}, {"expectedWeeks": 105}, {"expectedWeeks": 1.5}, {"expectedWeeks": True},
                        {"title": " "}, {"category": ""}, {"startDate": "2026-02-30"},
                        {"startDate": "9999-12-30"}, {"targetEndDate": "2026-02-30"}, {"category": "Custom"},
                        {"milestone": {"week": 3, "completed": True}}, {"milestone": {"week": 1, "completed": "false"}},
                        {"completion": 100}, {"status": STATUSES[2]}, {"milestone": {"week": 1, "description": "x" * 4001}},
                        {"milestone": {"week": 1, "summary": None}}, {"milestone": {"week": 1, "summary": True}},
                        {"milestone": {"week": 1, "summary": {}}}, {"milestone": {"week": 1, "summary": "x" * 4001}},
                        {"summary": None}, {"summary": True}, {"summary": {}}, {"summary": "x" * 4001}):
            with self.subTest(payload=str(payload)[:80]):
                self.assertEqual(self.update(**payload).status_code, 400)
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][0], self.task)
        self.assertEqual(self.first.post("/api/calendar/tasks", json=[]).status_code, 400)
        self.assertEqual(self.first.post("/api/calendar/tasks", json={"title": "Bad summary", "category": "HOUSE", "summary": None}).status_code, 400)
        self.assertEqual(self.first.patch("/api/calendar/tasks/missing", json={"revision": 1}).status_code, 404)
        self.assertEqual(self.first.patch(f'/api/calendar/tasks/{self.task["id"]}', json={"title": "No revision"}).status_code, 409)

    def test_weekly_summary_is_shared_and_independent_of_completion(self):
        self.assertTrue(all(m["summary"] == "" for m in self.task["milestones"]))
        self.update(milestone={"week": 1, "description": "Keep milestone details", "completed": True})
        before = self.task
        summary = '  本週成果，"保留原文"\r\n<script>just data</script>\n  '
        self.assertEqual(self.update(milestone={"week": 1, "summary": summary}).status_code, 200)
        self.assertEqual(self.task["revision"], before["revision"] + 1)
        self.assertEqual(self.task["milestones"][0]["summary"], summary)
        self.assertEqual(self.task["milestones"][0]["description"], "Keep milestone details")
        self.assertTrue(self.task["milestones"][0]["completed"])
        self.assertEqual((self.task["status"], self.task["completion"]), (before["status"], before["completion"]))
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][0], self.task)
        self.assertEqual(list_tasks(app.config["SHARED_DB"])[0], self.task)
        self.update(milestone={"week": 1, "completed": False})
        self.assertEqual(self.task["milestones"][0]["summary"], summary)
        self.update(title="Unrelated task edit")
        self.assertEqual(self.task["milestones"][0]["summary"], summary)
        self.update(milestone={"week": 1, "description": "New details"})
        self.assertEqual(self.task["milestones"][0]["summary"], summary)
        self.update(milestone={"week": 1, "summary": ""})
        self.assertEqual(self.task["milestones"][0]["summary"], "")
        self.assertEqual(self.task["milestones"][0]["description"], "New details")
        self.assertEqual((self.task["status"], self.task["completion"]), (STATUSES[0], 0))

    def test_task_summary_is_shared_and_independent_of_weekly_milestones(self):
        self.assertEqual(self.task["summary"], "")
        initial_summary = '  任務總覽，"quoted"\r\n保留空白  '
        response = self.first.post("/api/calendar/tasks", json={"title": "Task summary", "category": "TRAINING/CODING",
                                   "summary": initial_summary, "expectedWeeks": 2, "startDate": "2026-10-11"})
        self.assertEqual(response.status_code, 201)
        self.task = response.json["task"]
        self.assertEqual(self.task["summary"], initial_summary)
        self.assertTrue(all(m["summary"] == "" for m in self.task["milestones"]))
        self.update(milestone={"week": 1, "description": "Milestone details", "summary": "Weekly note", "completed": True})
        before = self.task
        summary = '  任務成果\r\n<script>literal data</script>\n  '
        self.assertEqual(self.update(summary=summary).status_code, 200)
        self.assertEqual(self.task["summary"], summary)
        self.assertEqual(self.task["revision"], before["revision"] + 1)
        self.assertEqual(self.task["milestones"], before["milestones"])
        for field in ("completion", "status", "startDate", "targetEndDate", "expectedWeeks"):
            self.assertEqual(self.task[field], before[field])
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][-1], self.task)
        self.assertEqual(list_tasks(app.config["SHARED_DB"])[-1], self.task)
        stale = self.second.patch(f'/api/calendar/tasks/{self.task["id"]}', json={"summary": "Stale overview", "revision": before["revision"]})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][-1], self.task)
        self.update(milestone={"week": 1, "summary": "Updated weekly note"})
        self.update(title="An unrelated edit")
        self.assertEqual(self.task["summary"], summary)
        before_clear = self.task
        self.update(summary="")
        self.assertEqual(self.task["summary"], "")
        self.assertEqual(self.task["milestones"], before_clear["milestones"])
        self.assertEqual(self.task["milestones"][0]["summary"], "Updated weekly note")

    def test_legacy_stored_summaries_default_without_rewriting(self):
        with closing(sqlite3.connect(app.config["SHARED_DB"])) as db:
            saved = json.loads(db.execute("SELECT data FROM calendar_tasks WHERE id=?", (self.task["id"],)).fetchone()[0])
            saved.pop("summary")
            for milestone in saved["milestones"]:
                milestone.pop("summary")
            legacy = json.dumps(saved, ensure_ascii=False)
            db.execute("UPDATE calendar_tasks SET data=? WHERE id=?", (legacy, self.task["id"]))
            db.commit()
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][0], self.task)
        with closing(sqlite3.connect(app.config["SHARED_DB"])) as db:
            self.assertEqual(db.execute("SELECT data FROM calendar_tasks WHERE id=?", (self.task["id"],)).fetchone()[0], legacy)
        self.assertEqual(self.update(milestone={"week": 1, "summary": "New summary"}).status_code, 200)
        self.assertEqual(self.task["milestones"][0]["summary"], "New summary")
        self.assertEqual(self.task["milestones"][1]["summary"], "")
        self.assertEqual(self.task["summary"], "")

    def test_categories_and_auto_dates_remain_shared(self):
        for category in TASK_CATEGORIES:
            with self.subTest(category=category):
                self.assertEqual(self.update(category=category).status_code, 200)
        self.update(startDate="2026-10-11", expectedWeeks=4, targetEndDate="2026-10-12")
        self.assertEqual(self.task["targetEndDate"], "2026-11-07")
        self.update(expectedWeeks=2)
        self.assertEqual(self.second.get("/api/calendar/tasks").json["tasks"][0]["targetEndDate"], "2026-10-24")
        self.update(startDate="")
        self.assertIsNone(list_tasks(app.config["SHARED_DB"])[0]["targetEndDate"])
        page = self.first.get("/calendar").data.decode()
        select = page.split('id="task-category"', 1)[1].split('</select>', 1)[0]
        import re
        self.assertEqual(re.findall(r'<option value="([^"]+)"', select), list(TASK_CATEGORIES))
        self.assertIn('id="task-end" type="date" readonly', page)
        self.assertNotIn('name="targetEndDate"', page)

    def test_calendar_does_not_replace_shared_csv(self):
        import io
        csv = b'Date,TimeStamp,HOUSE\n2026-10-11,08:00 - 09:00,House\n'
        saved = self.first.post("/api/analyze", data={"share": "true", "file": (io.BytesIO(csv), "log.csv")}).json
        self.update(milestone={"week": 1, "completed": True})
        self.assertEqual(self.second.get("/api/shared/week").json, saved)
        page = self.second.get("/calendar")
        self.assertEqual(page.status_code, 200)
        self.assertIn(b'id="calendar-view"', page.data)
        self.assertNotIn(b'data-view="colors"', page.data)
        self.assertNotIn(b'id="color-grid"', page.data)

    def test_delete_task_is_shared_and_preserves_other_tasks(self):
        from calendar_backup import parse_backup
        other = self.first.post('/api/calendar/tasks', json={"title":"Keep", "category":"HOUSE", "expectedWeeks":1}).json['task']
        response = self.first.delete(f'/api/calendar/tasks/{self.task["id"]}', json={"revision":self.task["revision"]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json['tasks'], [other])
        self.assertEqual(self.second.get('/api/calendar/tasks').json['tasks'], [other])
        self.assertEqual(list_tasks(app.config['SHARED_DB']), [other])
        self.assertEqual([t['id'] for t in parse_backup(self.first.get('/api/calendar/backup').data)], [other['id']])
        self.assertEqual(self.first.delete(f'/api/calendar/tasks/{self.task["id"]}', json={"revision":1}).status_code,404)
        self.assertEqual(self.first.delete(f'/api/calendar/tasks/{other["id"]}', json={"revision":other['revision']}).json['tasks'], [])

    def test_delete_rejects_stale_and_invalid_requests(self):
        revision = self.task['revision']
        self.update(milestone={"week":1,"completed":True})
        path = f'/api/calendar/tasks/{self.task["id"]}'
        self.assertEqual(self.second.delete(path,json={"revision":revision}).status_code,409)
        for payload in ({}, {"revision":True}, {"revision":"2"}, {"revision":self.task['revision'], "title":"Ignored"}):
            self.assertEqual(self.second.delete(path,json=payload).status_code,400)
        self.assertEqual(self.second.get('/api/calendar/tasks').json['tasks'], [self.task])


if __name__ == "__main__":
    unittest.main()
