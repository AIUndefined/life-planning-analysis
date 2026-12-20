"""Read time logs as data. Cell descriptions are never interpreted as commands."""

import csv
import io
import re
from collections import defaultdict
from datetime import datetime, timedelta

CATEGORY_COLORS = {
    "HOUSE": "#00BFFF",
    "PRIORITIZATION": "#33E0FF",
    "INTERVIEW": "#FF5733",
    "TOEIC/TOEFL": "#3342FF",
    "TRAINING/CODING": "#FFC299",
    "LAW": "#707070",
    "FAMILY": "#008000",
    "FINANCE": "#FFD700",
    "RELAXTION": "#000000",
    "INDIVIDUAL-LEARNING": "#6F7CFF",
    "INDIVIDUAL-LIFE": "#BFC7E6",
}
ALIASES = {"TOEIC/TOFEL": "TOEIC/TOEFL", "RELAXATION": "RELAXTION"}
PERIODS = {"midweek": 4, "week": 7}
MAX_ROWS = 10000


class LogError(ValueError):
    pass


def parse_date(value):
    for fmt in ("%m/%d/%Y", "%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(value.strip(), fmt).date()
        except ValueError:
            pass
    raise LogError(f"Invalid date '{value}'. Use M/D/YYYY or YYYY-MM-DD.")


def parse_time(value):
    value = re.sub(r"\s+", " ", value.strip().upper())
    for fmt in ("%I:%M %p", "%I:%M%p", "%H:%M"):
        try:
            return datetime.strptime(value, fmt).time()
        except ValueError:
            pass
    raise LogError(f"Invalid time '{value}'. Use 08:30 AM or 08:30.")


def read_log_records(content, include_notes=True):
    """Read dated activities and count unfilled slots before applying a reporting period."""
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise LogError("Please export the CSV using UTF-8 encoding.") from exc
    if "\x00" in text:
        raise LogError("This file is not a valid text CSV.")
    reader = csv.DictReader(io.StringIO(text, newline=""), strict=True)
    try:
        headers = [h.strip() for h in (reader.fieldnames or [])]
        if len(headers) != len(set(headers)):
            raise LogError("CSV headers must be unique.")
        if not {"Date", "TimeStamp"}.issubset(headers):
            raise LogError("Missing required columns: Date and TimeStamp.")
        if len(headers) > 60:
            raise LogError("This CSV has too many columns (maximum 60).")
        reader.fieldnames = headers
        category_columns = [h for h in headers if h not in ("Date", "Week", "TimeStamp")]
        if not category_columns:
            raise LogError("Include at least one category column, such as FINANCE or HOUSE.")
        records, blank_rows = [], 0
        for row_number, row in enumerate(reader, 2):
            if row_number > MAX_ROWS + 1:
                raise LogError(f"Upload at most {MAX_ROWS:,} time-log entries.")
            if None in row or any(v is None for v in row.values()):
                raise LogError(f"Entry {row_number - 1}: column count does not match the header.")
            if not any(v.strip() for v in row.values()):
                continue
            try:
                day = parse_date(row["Date"])
                times = re.split(r"\s*[-–—]\s*", row["TimeStamp"].strip())
                if len(times) != 2:
                    raise LogError("TimeStamp must contain a start and end time separated by '-'.")
                start = datetime.combine(day, parse_time(times[0]))
                end = datetime.combine(day, parse_time(times[1]))
                if end == start:
                    raise LogError("Start and end time cannot be identical.")
                if end < start:
                    end += timedelta(days=1)
                assignments = defaultdict(list)
                for name in category_columns:
                    if row[name].strip():
                        assignments[ALIASES.get(name, name)].append(row[name].strip())
                if not assignments:
                    blank_rows += 1
                    continue
                records.append({
                    "id": row_number - 1, "start": start, "end": end,
                    "categories": list(assignments),
                    "notes": " · ".join(" / ".join(v) for v in assignments.values()) if include_notes else "",
                    "note_sections": [{"category": name, "text": " / ".join(values)} for name, values in assignments.items()] if include_notes else [],
                })
            except LogError as exc:
                raise LogError(f"Entry {row_number - 1}: {exc}") from exc
    except csv.Error as exc:
        raise LogError("CSV quoting is invalid. Export the file again as CSV.") from exc
    return records, blank_rows


def parse_csv(content, period="week", filename="time-log.csv", include_notes=True):
    if period not in PERIODS:
        raise LogError("Choose Pre-Midweek or Past week.")
    records, blank_rows = read_log_records(content, include_notes)
    if not records:
        raise LogError("No categorized time entries found. Fill a category cell for each time slot.")
    dates = [record["start"].date() for record in records]
    week_start = sunday_of(min(dates))
    if any(d < week_start or d >= week_start + timedelta(days=7) for d in dates):
        raise LogError("Upload one Sunday–Saturday week at a time.")
    return analyze_week(records, week_start, period, filename, blank_rows)


def sunday_of(day):
    return day - timedelta(days=(day.weekday() + 1) % 7)


def analyze_week(records, week_start, period, filename, blank_rows=0):
    """Summarize records using the same calendar rules for uploads and archive reviews."""
    warnings = []
    split_rows = sum(len(record["categories"]) > 1 for record in records)
    day_count = PERIODS[period]
    window_start = datetime.combine(week_start, datetime.min.time())
    window_end = window_start + timedelta(days=day_count)
    daily_totals = defaultdict(lambda: defaultdict(float))
    totals, sessions, intervals = defaultdict(float), defaultdict(int), defaultdict(list)
    entries, excluded = [], 0
    for record in records:
        start, end = max(record["start"], window_start), min(record["end"], window_end)
        if end <= start:
            excluded += 1
            continue
        minutes = (end - start).total_seconds() / 60
        portion = minutes / len(record["categories"])
        for category in record["categories"]:
            totals[category] += portion
            sessions[category] += 1
        cursor = start
        while cursor < end:
            boundary = min(end, datetime.combine(cursor.date() + timedelta(days=1), datetime.min.time()))
            day_minutes = (boundary - cursor).total_seconds() / 60
            for category in record["categories"]:
                daily_totals[cursor.date().isoformat()][category] += day_minutes / len(record["categories"])
            intervals[cursor.date().isoformat()].append((cursor, boundary))
            cursor = boundary
        entries.append({
            "id": record["id"], "date": start.date().isoformat(),
            "day": start.strftime("%a"), "start": start.strftime("%H:%M"),
            "end": end.strftime("%H:%M"), "end_date": end.date().isoformat(),
            "minutes": minutes, "categories": record["categories"],
            "notes": record["notes"], "allocated_minutes": portion,
            "note_sections": record["note_sections"],
        })
    if not entries:
        raise LogError("No entries fall in Sunday–Wednesday. Choose Past week for this file.")
    unique_minutes = 0
    for ranges in intervals.values():
        merged = []
        for start, end in sorted(ranges):
            if merged and start < merged[-1][1]:
                merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
            else:
                merged.append((start, end))
        unique_minutes += sum((end - start).total_seconds() / 60 for start, end in merged)
    total_minutes = sum(totals.values())
    overlap_minutes = total_minutes - unique_minutes
    if overlap_minutes > 0:
        warnings.append(f"{overlap_minutes / 60:g}h of overlapping entries. Logged hours count each entry; occupied time is {unique_minutes / 60:g}h.")
    if split_rows:
        warnings.append(f"{split_rows} multi-category entry is split evenly between its categories." if split_rows == 1 else f"{split_rows} multi-category entries are split evenly between categories.")
    if blank_rows:
        warnings.append(f"{blank_rows} uncategorized entry was excluded." if blank_rows == 1 else f"{blank_rows} uncategorized entries were excluded.")
    if excluded:
        warnings.append(f"{excluded} entries outside Sunday–Wednesday were excluded.")
    colors = dict(CATEGORY_COLORS)
    for category in totals:
        if category not in colors:
            colors[category] = "#8B9DA5"
    days = []
    for offset in range(day_count):
        day = week_start + timedelta(days=offset)
        values = dict(daily_totals[day.isoformat()])
        days.append({"date": day.isoformat(), "label": day.strftime("%a"), "minutes": sum(values.values()), "categories": values, "has_entries": bool(values)})
    missing_days = [day["label"] for day in days if not day["has_entries"]]
    if missing_days:
        warnings.append("No categorized entries on " + ", ".join(missing_days) + ". These days contribute 0 to the period average; they may be unlogged.")
    categories = [{"name": name, "color": colors[name], "minutes": totals[name], "sessions": sessions[name], "percent": totals[name] / total_minutes * 100} for name in colors]
    categories.sort(key=lambda item: (-item["minutes"], item["name"]))
    entries.sort(key=lambda entry: (entry["date"], entry["start"], entry["id"]))
    return {
        "notes_complete": True, "filename": filename, "period": period, "start_date": week_start.isoformat(),
        "end_date": (week_start + timedelta(days=day_count - 1)).isoformat(),
        "total_minutes": total_minutes, "occupied_minutes": unique_minutes,
        "overlap_minutes": overlap_minutes, "average_minutes": total_minutes / day_count,
        "entry_count": len(entries), "active_categories": sum(value > 0 for value in totals.values()),
        "logged_days": sum(day["has_entries"] for day in days), "day_count": day_count,
        "categories": categories, "days": days, "entries": entries,
        "warnings": warnings, "excluded_entries": excluded,
    }
