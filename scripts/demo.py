"""Start the public demo on a dedicated loopback port."""
import argparse
import os
import sys
from pathlib import Path

from waitress import serve

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5056)
    args = parser.parse_args()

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
    serve(app, host=args.host, port=args.port)
