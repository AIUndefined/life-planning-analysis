"""Start the public demo on a dedicated loopback port."""
import os
import sys
from pathlib import Path

from waitress import serve

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    os.environ["LIFE_PLANNING_PUBLIC_DEMO"] = "1"

    from app import app
    from calendar_tasks import TASK_CATEGORIES, list_tasks, save_task

    database = app.config["SHARED_DB"]
    if not list_tasks(database):
        save_task(database, {
            "title": "Build a miniature herb garden",
            "summary": "Plan containers, plant seeds, and track the first sprouts.",
            "category": next(iter(TASK_CATEGORIES)),
            "expectedWeeks": 3,
            "startDate": "2026-01-04",
            "milestone": {"week": 1, "description": "Choose containers and sketch the layout."},
        })
    serve(app, host="127.0.0.1", port=5056)
