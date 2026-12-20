"""Flask application for a weekly time-log dashboard."""

import csv
import io
import json
import os
import re
import sqlite3
import shared_store
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
from flask import Flask, jsonify, render_template, request, send_file
from werkzeug.utils import secure_filename
from werkzeug.exceptions import RequestEntityTooLarge
from analysis import CATEGORY_COLORS, PERIODS, LogError, parse_csv
from calendar_tasks import TASK_CATEGORIES, calendar_api
from log_history import archive_review, archive_weeks, history_page, history_summary

ROOT = Path(__file__).resolve().parent
app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024
EXAMPLES_DIR = ROOT / "examples"
ARCHIVE_EXAMPLE_DIR = EXAMPLES_DIR / "history"
PUBLIC_DEMO = os.environ.get("LIFE_PLANNING_PUBLIC_DEMO") == "1"
app.config["SHARED_DB"] = ROOT / ".data" / ("demo.sqlite3" if PUBLIC_DEMO else "shared.sqlite3")
app.config["HISTORY_DIR"] = ARCHIVE_EXAMPLE_DIR if PUBLIC_DEMO or not (ROOT / "db").is_dir() else ROOT / "db"
app.register_blueprint(calendar_api)
SAMPLES = {
    "week": "sample-week.csv",
    "midweek": "sample-midweek.csv",
}


@app.before_request
def restrict_public_demo_writes():
    if PUBLIC_DEMO and request.method not in {"GET", "HEAD", "OPTIONS"}:
        if request.endpoint not in {"analyze", "export_summary"}:
            return jsonify(error="The public demonstration is read-only."), 403


@app.after_request
def response_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/")
@app.get("/calendar")
@app.get("/history")
def index():
    return render_template("index.html", task_categories=TASK_CATEGORIES)


@app.get("/api/history")
def archived_entries():
    try:
        return jsonify(history_page(
            app.config["HISTORY_DIR"], request.args.get("q", ""), request.args.get("category", ""),
            request.args.get("page", 1, type=int), selected_date=request.args.get("date", ""),
            reload=request.args.get("reload") == "1",
        ))
    except OSError:
        return jsonify(error="The log archive is unavailable."), 503


@app.get("/api/history/weeks")
def archived_weeks():
    try:
        return jsonify(weeks=archive_weeks(app.config["HISTORY_DIR"]))
    except OSError:
        return jsonify(error="The log archive is unavailable."), 503


@app.get("/api/history/weeks/<week>/<period>")
def archived_week(week, period):
    if period not in PERIODS:
        return jsonify(error="Unknown period."), 400
    try:
        data = archive_review(app.config["HISTORY_DIR"], week, period)
    except LogError as exc:
        return jsonify(error=str(exc)), 400
    except OSError:
        return jsonify(error="The log archive is unavailable."), 503
    if data is None:
        return jsonify(error="No archived entries for this week."), 404
    if request.args.get("download") == "1":
        return category_summary(data, {}, f'tempo-archive-{week}-{period}-summary.csv')
    return jsonify(data)


@app.get("/api/history/summary")
def download_history_summary():
    try:
        minutes, entries, dates, months = history_summary(
            app.config["HISTORY_DIR"], request.args.get("q", ""),
            request.args.get("category", ""), request.args.get("date", ""),
        )
    except OSError:
        return jsonify(error="The log archive is unavailable."), 503
    rows = [["Category", "Hours", "Share (%)", "Entries", "First date", "Last date", "Scope", "Month", "Top category", "Top category hours"]]
    total = sum(minutes.values())
    for name in sorted(minutes, key=lambda name: (-minutes[name], name)):
        rows.append([spreadsheet_text(name), f"{minutes[name] / 60:.4f}",
                     f"{minutes[name] / total * 100:.4f}", entries[name], dates[0], dates[-1], "Category", "", "", ""])
    for month, summary in sorted(months.items(), reverse=True):
        by_category = summary["minutes"]
        top = min(by_category, key=lambda name: (-by_category[name], name))
        rows.append(["", f"{sum(by_category.values()) / 60:.4f}", "", summary["entries"],
                     "", "", "Monthly highlight", month, spreadsheet_text(top),
                     f"{by_category[top] / 60:.4f}"])
    return csv_attachment(rows, "tempo-log-history-summary.csv")


@app.get("/health")
def health():
    return jsonify(status="ok", app="tempo", version="1.0.0")


@app.get("/api/config")
def config():
    return jsonify(category_colors=CATEGORY_COLORS)


@app.get("/api/template/<period>")
def download_template(period):
    """An Excel-friendly blank time log; template slots are never recorded work."""
    if period not in SAMPLES:
        return jsonify(error="Unknown period."), 400
    try:
        chosen = request.args.get("start")
        if chosen is not None:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", chosen):
                raise ValueError
            chosen = date.fromisoformat(chosen)
            if chosen.weekday() != 6:
                return jsonify(error="Choose a Sunday to download a template."), 400
        else:
            chosen = datetime.now(ZoneInfo("Asia/Taipei")).date()
        sunday = chosen - timedelta(days=(chosen.weekday() + 1) % 7)
        days = [sunday + timedelta(days=offset) for offset in range(4 if period == "midweek" else 7)]
    except (ValueError, OverflowError):
        return jsonify(error="Choose a valid template date."), 400
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["Date", "Week", "TimeStamp", *TASK_CATEGORIES])
    for index, day in enumerate(days):
        writer.writerow([day.isoformat(), ("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")[index],
                         "08:30 AM - 09:30 AM", *([""] * len(TASK_CATEGORIES))])
    return send_file(io.BytesIO(output.getvalue().encode("utf-8-sig")), mimetype="text/csv",
                     as_attachment=True, download_name=f"life-planning-{sunday.isoformat()}-{period}-template.csv")


@app.get("/api/demo/<period>")
def demo(period):
    if period not in SAMPLES:
        return jsonify(error="Unknown period."), 400
    path = EXAMPLES_DIR / SAMPLES[period]
    try:
        data = parse_csv(path.read_bytes(), period, path.name, include_notes=False)
    except (OSError, LogError):
        return jsonify(error="The example is unavailable. Please upload a CSV."), 503
    data["is_demo"] = True
    return jsonify(data)


@app.post("/api/analyze")
def analyze():
    file = request.files.get("file")
    if file is None or not file.filename:
        return jsonify(error="Choose a CSV file to analyze."), 400
    if not file.filename.lower().endswith(".csv"):
        return jsonify(error="Please choose a .csv file."), 400
    try:
        content = file.read()
        data = parse_csv(content, request.form.get("period", "week"), secure_filename(file.filename) or "time-log.csv")
    except LogError as exc:
        return jsonify(error=str(exc)), 400
    data["is_demo"] = False
    if not PUBLIC_DEMO and request.form.get("share") == "true":
        try:
            data = shared_store.save(app.config["SHARED_DB"], content, data)
        except (OSError, sqlite3.Error):
            return jsonify(error="Could not save the shared CSV. Please try again."), 503
    return jsonify(data)


@app.get("/api/shared")
def shared_manifest():
    try:
        return jsonify(shared_store.manifest(app.config["SHARED_DB"]))
    except (OSError, sqlite3.Error):
        return jsonify(error="Shared CSV storage is unavailable."), 503


@app.get("/api/shared/<period>")
def shared_analysis(period):
    if period not in SAMPLES:
        return jsonify(error="Unknown period."), 400
    try:
        data = shared_store.load(app.config["SHARED_DB"], period)
    except (OSError, sqlite3.Error):
        return jsonify(error="Shared CSV storage is unavailable."), 503
    if data is None:
        return jsonify(error="No shared CSV for this period."), 404
    return jsonify(data)


@app.errorhandler(RequestEntityTooLarge)
def oversized(_error):
    return jsonify(error="This file is too large. Choose a CSV under 5 MB."), 413


@app.post("/api/export")
def export_summary():
    """Return a browser-native summary from an upload, shared CSV, or example."""
    period = request.form.get("period", "week")
    file = request.files.get("file")
    try:
        if file and file.filename and file.filename.lower().endswith(".csv"):
            data = parse_csv(file.read(), period, include_notes=False)
        elif request.form.get("shared") == "true" and period in SAMPLES and not PUBLIC_DEMO:
            data = shared_store.load(app.config["SHARED_DB"], period)
            if data is None:
                raise LogError("No shared CSV for this period.")
        elif request.form.get("demo") == period and period in SAMPLES:
            data = parse_csv((EXAMPLES_DIR / SAMPLES[period]).read_bytes(), period, include_notes=False)
        else:
            raise LogError("Choose a CSV or example to export.")
        colors = json.loads(request.form.get("colors", "{}"))
        if not isinstance(colors, dict):
            raise LogError("Category colors must be an object.")
    except (LogError, ValueError, OSError, sqlite3.Error) as exc:
        return jsonify(error=str(exc)), 400
    return category_summary(data, colors, f'tempo-{data["start_date"]}-{period}-summary.csv')


def spreadsheet_text(value):
    return "'" + value if value.lstrip().startswith(("=", "+", "@", "-")) or value.startswith(("\t", "\r", "\n")) else value


def category_summary(data, colors, filename):
    rows = [["Category", "Hours", "Share (%)", "Entries", "Color", "Period start", "Period end", "Occupied hours", "Overlap hours"]]
    for category in data["categories"]:
        name = category["name"]
        chosen_color = colors.get(name, category["color"])
        if not isinstance(chosen_color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", chosen_color):
            chosen_color = category["color"]
        rows.append([spreadsheet_text(name), f'{category["minutes"] / 60:.4f}', f'{category["percent"]:.4f}', category["sessions"], chosen_color, data["start_date"], data["end_date"], f'{data["occupied_minutes"] / 60:.4f}', f'{data["overlap_minutes"] / 60:.4f}'])
    return csv_attachment(rows, filename)


def csv_attachment(rows, filename):
    output = io.StringIO(newline="")
    csv.writer(output).writerows(rows)
    content = io.BytesIO(output.getvalue().encode("utf-8-sig"))
    return send_file(content, mimetype="text/csv", as_attachment=True, download_name=filename)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5055, debug=False)
