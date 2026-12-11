"""Lossless versioned CSV backups with validated, atomic task append."""
import csv
import io
import json
import re
from uuid import uuid4

import shared_store
from calendar_tasks import MAX_WEEKS, TaskError, list_tasks, task_table, validate

LEGACY_FIELDS = ("backupVersion", "taskId", "category", "title", "startDate", "targetEndDate",
                 "expectedWeeks", "week", "description", "completed")
VERSION_2_FIELDS = LEGACY_FIELDS[:-1] + ("summary", "completed")
FIELDS = VERSION_2_FIELDS[:4] + ("taskSummary",) + VERSION_2_FIELDS[4:]
TASK_FIELDS = ("category", "title", "startDate", "targetEndDate", "expectedWeeks")
MAX_BYTES = 5 * 1024 * 1024
MAX_TASKS = 1000


def needs_escape(value):
    return value.startswith(("'", "\t", "\r")) or value.lstrip(" \t\r\n").startswith(("=", "+", "-", "@"))


def csv_text(value):
    """Escape spreadsheet formulas and literal apostrophes reversibly."""
    value = value or ""
    return "'" + value if needs_escape(value) else value


def restore_text(value):
    return value[1:] if value.startswith("'") and needs_escape(value[1:]) else value


def export_backup(tasks):
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=FIELDS)
    writer.writeheader()
    for task in tasks:
        for milestone in task["milestones"]:
            writer.writerow(dict(backupVersion="3", taskId=task["id"],
                                 **{field: csv_text(str(task.get(field) or "")) for field in TASK_FIELDS},
                                 taskSummary=csv_text(task.get("summary", "")),
                                 week=milestone["week"], description=csv_text(milestone["description"]),
                                 summary=csv_text(milestone.get("summary", "")),
                                 completed="true" if milestone["completed"] else "false"))
    return output.getvalue().encode("utf-8-sig")


def parse_backup(content):
    if len(content) > MAX_BYTES:
        raise TaskError("Choose a task backup CSV under 5 MB.", 413)
    try:
        source = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise TaskError("Please export the CSV using UTF-8 encoding.") from None
    if "\0" in source:
        raise TaskError("This is not a valid task backup CSV.")
    reader = csv.DictReader(io.StringIO(source, newline=""), strict=True)
    tasks = {}
    try:
        headers = reader.fieldnames
        if headers is not None and len(headers) == len(FIELDS) and set(headers) == set(FIELDS):
            version = "3"
        elif headers is not None and len(headers) == len(VERSION_2_FIELDS) and set(headers) == set(VERSION_2_FIELDS):
            version = "2"
        elif headers is not None and len(headers) == len(LEGACY_FIELDS) and set(headers) == set(LEGACY_FIELDS):
            version = "1"
        else:
            raise TaskError("This is not a task backup CSV. Use Download backup to create one.")
        for row in reader:
            if None in row or any(value is None for value in row.values()):
                raise TaskError("Backup row has missing or extra columns.")
            if row["backupVersion"] != version:
                raise TaskError("Unsupported task backup version.")
            task_id = row["taskId"]
            if not re.fullmatch(r"[0-9a-f]{32}", task_id):
                raise TaskError("Invalid task ID in backup.")
            metadata = {field: restore_text(row[field]) for field in TASK_FIELDS}
            metadata["summary"] = restore_text(row.get("taskSummary", ""))
            if len(metadata["summary"]) > 4000:
                raise TaskError("Invalid summary.")
            for field in ("expectedWeeks", "week"):
                if not re.fullmatch(r"[0-9]{1,3}", row[field]) or not 1 <= int(row[field]) <= MAX_WEEKS:
                    raise TaskError("Invalid week count in backup.")
            metadata["expectedWeeks"] = int(row["expectedWeeks"])
            week = int(row["week"])
            if row["completed"].strip().lower() not in ("true", "false"):
                raise TaskError("Invalid completion value.")
            if task_id not in tasks:
                if len(tasks) >= MAX_TASKS:
                    raise TaskError("A task backup supports up to 1,000 tasks per import.")
                tasks[task_id] = {"metadata": metadata, "milestones": {}}
            task = tasks[task_id]
            if metadata != task["metadata"]:
                raise TaskError("Task details must match across all its backup rows.")
            if week in task["milestones"]:
                raise TaskError("A week appears more than once for the same task.")
            task["milestones"][week] = {"week": week, "description": restore_text(row["description"]),
                                        "summary": restore_text(row.get("summary", "")),
                                        "completed": row["completed"].strip().lower() == "true"}
            # Apply the same content rules to active and retained weeks.
            for field in ("description", "summary"):
                if len(task["milestones"][week][field]) > 4000:
                    raise TaskError(f"Invalid {field}.")
        result = []
        for task_id, task in tasks.items():
            milestones = task["milestones"]
            last = max(max(milestones), task["metadata"]["expectedWeeks"])
            if set(milestones) != set(range(1, last + 1)):
                raise TaskError("Backup is missing one or more milestone weeks.")
            result.append(validate({}, dict(task["metadata"], id=task_id,
                                            milestones=[milestones[w] for w in sorted(milestones)])))
        return result
    except csv.Error:
        raise TaskError("CSV quoting is invalid. Export the file again as CSV.") from None


def append_backup(path, content):
    tasks = parse_backup(content)  # Validate the entire file before any task is written.
    imported_ids = []
    with shared_store.connect(path) as connection:
        task_table(connection)
        connection.execute("BEGIN IMMEDIATE")
        existing_ids = {row[0] for row in connection.execute("SELECT id FROM calendar_tasks")}
        for task in tasks:
            while task["id"] in existing_ids:
                task["id"] = uuid4().hex
            existing_ids.add(task["id"])
            connection.execute("INSERT INTO calendar_tasks VALUES (?, ?, 1)",
                               (task["id"], json.dumps(task, ensure_ascii=False)))
            imported_ids.append(task["id"])
    return {"tasks": list_tasks(path), "importedCount": len(tasks), "importedIds": imported_ids}
