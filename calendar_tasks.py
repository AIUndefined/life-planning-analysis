"""Calendar tasks, deterministic progress, and revision-checked shared storage."""
import json
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from uuid import uuid4

from flask import Blueprint, current_app, jsonify, request, Response
import sqlite3
import shared_store

MAX_WEEKS = 104
TASK_CATEGORIES = ("TRAINING/CODING", "INTERVIEW", "PRIORITIZATION", "TOEIC/TOEFL",
                   "INDIVIDUAL-LEARNING", "INDIVIDUAL-LIFE", "FAMILY", "HOUSE",
                   "FINANCE", "LAW", "RELAXTION")
STATUSES = ("⏱️ 尚未開始", "⏳ 進行中", "✅ 完成")
calendar_api = Blueprint("calendar_tasks", __name__)


class TaskError(ValueError):
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code = code


def text(value, name, maximum, required=False):
    if not isinstance(value, str) or len(value) > maximum or (required and not value.strip()):
        raise TaskError(f"Invalid {name}.")
    return value if name in ("description", "summary") else value.strip()


def whole_number(value, name, maximum):
    if type(value) is not int or not 1 <= value <= maximum:
        raise TaskError(f"Invalid {name}.")
    return value


def optional_date(value):
    if value in (None, ""):
        return None
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise TaskError("Invalid date.")
    try:
        date.fromisoformat(value)
    except ValueError:
        raise TaskError("Invalid date.") from None
    return value


def target_end_date(start_date, expected_weeks):
    """The target is the inclusive last day of the final planned week."""
    if not start_date:
        return None
    try:
        return (date.fromisoformat(start_date) + timedelta(days=expected_weeks * 7 - 1)).isoformat()
    except OverflowError:
        raise TaskError("Invalid date.") from None


def validate(payload, existing=None):
    """Accept editable fields only; status/progress are never input fields."""
    if not isinstance(payload, dict):
        raise TaskError("Invalid task data.")
    fields = {"category", "title", "summary", "startDate", "targetEndDate", "expectedWeeks", "milestone", "revision"}
    if payload.keys() - fields:
        raise TaskError("Only task details and milestones can be edited.")
    task = dict(existing or {"id": uuid4().hex, "category": "", "title": "", "summary": "",
                            "expectedWeeks": 4, "startDate": None, "targetEndDate": None,
                            "milestones": []})
    task["title"] = text(payload.get("title", task["title"]), "title", 160, True)
    task["summary"] = text(payload.get("summary", task.get("summary", "")), "summary", 4000)
    task["category"] = text(payload.get("category", task["category"]), "category", 80, True)
    if task["category"] not in TASK_CATEGORIES:
        raise TaskError("Choose one of the listed task categories.")
    task["expectedWeeks"] = whole_number(payload.get("expectedWeeks", task["expectedWeeks"]), "expected weeks", MAX_WEEKS)
    task["startDate"] = optional_date(payload.get("startDate", task["startDate"]))
    # Read legacy API/backup values for date validity, then derive the target.
    optional_date(payload.get("targetEndDate", task.get("targetEndDate")))
    task["targetEndDate"] = target_end_date(task["startDate"], task["expectedWeeks"])
    if task["startDate"]:
        try:
            retained_weeks = max([task["expectedWeeks"]] + [m["week"] for m in task["milestones"]])
            date.fromisoformat(task["startDate"]) + timedelta(days=retained_weeks * 7 - 1)
        except OverflowError:
            raise TaskError("Invalid date.") from None
    # Retain weeks outside the current plan so reducing and re-expanding is lossless.
    milestones = {m["week"]: dict(m, summary=text(m.get("summary", ""), "summary", 4000))
                  for m in task["milestones"]}
    for week in range(1, task["expectedWeeks"] + 1):
        milestones.setdefault(week, {"week": week, "description": "", "summary": "", "completed": False})
    if "milestone" in payload:
        edit = payload["milestone"]
        if not isinstance(edit, dict) or edit.keys() - {"week", "description", "summary", "completed"}:
            raise TaskError("Invalid milestone.")
        week = whole_number(edit.get("week"), "week", task["expectedWeeks"])
        if "description" in edit:
            milestones[week]["description"] = text(edit["description"], "description", 4000)
        if "summary" in edit:
            milestones[week]["summary"] = text(edit["summary"], "summary", 4000)
        if "completed" in edit:
            if type(edit["completed"]) is not bool:
                raise TaskError("Invalid completion value.")
            milestones[week]["completed"] = edit["completed"]
    task["milestones"] = [milestones[w] for w in sorted(milestones)]
    return task


def derived(task, today=None):
    """Only planned weeks count. Dates label weeks but never change status."""
    active = [m for m in task["milestones"] if m["week"] <= task["expectedWeeks"]]
    completed = sum(m["completed"] for m in active)
    weeks = task["expectedWeeks"]
    status = STATUSES[2] if completed == weeks else STATUSES[1] if completed else STATUSES[0]
    start = date.fromisoformat(task["startDate"]) if task.get("startDate") else None
    milestones = []
    for milestone in task["milestones"]:
        item = dict(milestone, summary=milestone.get("summary", ""), active=milestone["week"] <= weeks)
        if start:
            first = start + timedelta(days=(milestone["week"] - 1) * 7)
            item.update(startDate=first.isoformat(), endDate=(first + timedelta(days=6)).isoformat())
        milestones.append(item)
    end = target_end_date(task.get("startDate"), weeks)
    today = today if today is not None else datetime.now(ZoneInfo("Asia/Taipei")).date()
    overdue = bool(end and today > date.fromisoformat(end) and completed < weeks)
    return dict(task, summary=task.get("summary", ""), milestones=milestones, completedWeeks=completed,
                completion=round(completed * 100 / weeks, 1), status=status,
                targetEndDate=end, overdue=overdue)


def task_table(connection):
    connection.execute("""CREATE TABLE IF NOT EXISTS calendar_tasks (
        id TEXT PRIMARY KEY, data TEXT NOT NULL, revision INTEGER NOT NULL)""")


def list_tasks(path):
    with shared_store.connect(path) as connection:
        task_table(connection)
        rows = connection.execute("SELECT data, revision FROM calendar_tasks ORDER BY rowid").fetchall()
    return [derived(dict(json.loads(row["data"]), revision=row["revision"])) for row in rows]


def save_task(path, payload, task_id=None):
    with shared_store.connect(path) as connection:
        task_table(connection)
        connection.execute("BEGIN IMMEDIATE")
        existing = None
        revision = 1
        if task_id:
            row = connection.execute("SELECT data, revision FROM calendar_tasks WHERE id=?", (task_id,)).fetchone()
            if row is None:
                raise TaskError("Task not found.", 404)
            if type(payload) is not dict or type(payload.get("revision")) is not int or payload["revision"] != row["revision"]:
                raise TaskError("This task changed elsewhere. Refresh tasks before saving again.", 409)
            existing = json.loads(row["data"])
            revision = row["revision"] + 1
        task = validate(payload, existing)
        connection.execute("""INSERT INTO calendar_tasks VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET data=excluded.data, revision=excluded.revision""",
            (task["id"], json.dumps(task, ensure_ascii=False), revision))
    return derived(dict(task, revision=revision))


@calendar_api.errorhandler(TaskError)
def task_error(error):
    return jsonify(error=str(error)), error.code


@calendar_api.errorhandler(sqlite3.Error)
@calendar_api.errorhandler(OSError)
def storage_error(_error):
    return jsonify(error="Task storage is unavailable. Please try again."), 503


@calendar_api.get("/api/calendar/tasks")
def get_tasks():
    return jsonify(tasks=list_tasks(current_app.config["SHARED_DB"]))


@calendar_api.post("/api/calendar/tasks")
def create_task():
    return jsonify(task=save_task(current_app.config["SHARED_DB"], request.get_json(silent=True))), 201


@calendar_api.patch("/api/calendar/tasks/<task_id>")
def update_task(task_id):
    return jsonify(task=save_task(current_app.config["SHARED_DB"], request.get_json(silent=True), task_id))


@calendar_api.delete("/api/calendar/tasks/<task_id>")
def delete_task(task_id):
    payload = request.get_json(silent=True)
    with shared_store.connect(current_app.config["SHARED_DB"]) as connection:
        task_table(connection)
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute("SELECT revision FROM calendar_tasks WHERE id=?", (task_id,)).fetchone()
        if row is None:
            raise TaskError("Task not found.", 404)
        if not isinstance(payload, dict) or payload.keys() != {"revision"} or type(payload["revision"]) is not int:
            raise TaskError("Invalid task data.")
        if payload["revision"] != row["revision"]:
            raise TaskError("This task changed elsewhere. Refresh tasks before saving again.", 409)
        connection.execute("DELETE FROM calendar_tasks WHERE id=?", (task_id,))
    return jsonify(tasks=list_tasks(current_app.config["SHARED_DB"]))


@calendar_api.get("/api/calendar/backup")
def download_backup():
    from calendar_backup import export_backup
    return Response(export_backup(list_tasks(current_app.config["SHARED_DB"])), mimetype="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="task-milestones-backup.csv"'})


@calendar_api.post("/api/calendar/import")
def upload_backup():
    from calendar_backup import MAX_BYTES, append_backup
    file = request.files.get("file")
    if not file or not file.filename or not file.filename.lower().endswith(".csv"):
        raise TaskError("Choose a task backup .csv file.")
    return jsonify(append_backup(current_app.config["SHARED_DB"], file.read(MAX_BYTES + 1)))
