"""Search the dated activities in the server's CSV archive."""

from collections import Counter, defaultdict
from datetime import date, datetime
from functools import lru_cache
from pathlib import Path
from stat import S_ISREG

from analysis import CATEGORY_COLORS, PERIODS, LogError, analyze_week, read_log_records, sunday_of

PAGE_SIZE = 20


@lru_cache(maxsize=1)
def _index(files):
    entries = {}
    skipped = []
    categories = set()
    for path, *_ in files:
        try:
            records, _ = read_log_records(path.read_bytes())
        except (OSError, LogError):
            skipped.append(path.name)
            continue
        # Midweek and full-week files overlap. Match copies across files while
        # retaining repeated rows within a single file and distinct revisions.
        occurrences = Counter()
        for record in records:
            start, end = record["start"], record["end"]
            sections = record["note_sections"]
            activity = (start, end, tuple(sorted((s["category"], s["text"]) for s in sections)))
            key = (activity, occurrences[activity])
            occurrences[activity] += 1
            if key not in entries:
                entries[key] = {
                    "date": start.date().isoformat(), "end_date": end.date().isoformat(),
                    "start": start.strftime("%H:%M"), "end": end.strftime("%H:%M"),
                    "day": start.strftime("%a"), "categories": record["categories"],
                    "note_sections": sections, "sources": [],
                }
                categories.update(record["categories"])
            entries[key]["sources"].append(path.name)

    index = []
    by_start = sorted(entries.values(), key=lambda entry: entry["start"])
    for entry in sorted(by_start, key=lambda entry: entry["date"], reverse=True):
        searchable = " ".join([
            entry["date"], entry["end_date"], entry["start"], entry["end"],
            *entry["sources"], *entry["categories"], *(s["text"] for s in entry["note_sections"]),
        ]).casefold()
        index.append((entry, searchable))
    palette = [{"name": name, "color": CATEGORY_COLORS.get(name, "#8B9DA5")} for name in sorted(categories)]
    weeks = defaultdict(list)
    for entry, _ in index:
        weeks[sunday_of(date.fromisoformat(entry["date"])).isoformat()].append(entry)
    return index, palette, skipped, weeks


def _archive(directory: Path, reload=False):
    files = []
    for path in directory.iterdir():
        if path.name.startswith(".") or path.suffix.lower() != ".csv":
            continue
        try:
            info = path.lstat()
        except FileNotFoundError:
            continue
        if S_ISREG(info.st_mode):
            files.append((path, info.st_size, info.st_mtime_ns, info.st_ctime_ns))

    if reload:
        _index.cache_clear()
    return _index(tuple(sorted(files)))


def _matching_entries(index, query, category):
    terms = query.casefold().split()
    return [entry for entry, text in index
            if (not category or category in entry["categories"]) and all(term in text for term in terms)]


def history_page(directory: Path, query="", category="", page=1, selected_date="", reload=False):
    index, categories, skipped, _ = _archive(directory, reload)
    matches = _matching_entries(index, query, category)
    # Calendar markers reflect the whole search, even when viewing a single day or page.
    calendar = {
        "months": sorted({entry["date"][:7] for entry, _ in index}, reverse=True),
        "days": Counter(entry["date"] for entry in matches),
    }
    if selected_date:
        matches = [entry for entry in matches if entry["date"] == selected_date]
    page = max(1, min(page, (len(matches) + PAGE_SIZE - 1) // PAGE_SIZE))
    offset = (page - 1) * PAGE_SIZE
    return {
        "entries": matches[offset:offset + PAGE_SIZE], "total": len(matches), "page": page,
        "page_size": PAGE_SIZE, "categories": categories, "skipped_files": skipped, "calendar": calendar,
    }


def archive_weeks(directory):
    _, _, _, weeks = _archive(directory)
    return [{"start": week, "midweek": any(
        (date.fromisoformat(entry["date"]) - date.fromisoformat(week)).days < PERIODS["midweek"]
        for entry in entries
    )} for week, entries in sorted(weeks.items(), reverse=True)]


def _interval(entry):
    return (datetime.fromisoformat(f'{entry["date"]}T{entry["start"]}'),
            datetime.fromisoformat(f'{entry["end_date"]}T{entry["end"]}'))


def archive_review(directory, week, period):
    _, _, _, weeks = _archive(directory)
    records = []
    for entry in weeks.get(week, []):
        start, end = _interval(entry)
        records.append({
            "id": len(records) + 1, "start": start, "end": end,
            "categories": entry["categories"], "note_sections": entry["note_sections"],
            "notes": " · ".join(section["text"] for section in entry["note_sections"]),
        })
    if not records:
        return None
    data = analyze_week(records, date.fromisoformat(week), period, "Log history")
    data["archive_week"] = week
    return data


def history_summary(directory, query="", category="", selected_date=""):
    index, _, _, _ = _archive(directory)
    minutes = defaultdict(float)
    entries = Counter()
    dates = set()
    months = {}
    for entry in _matching_entries(index, query, category):
        if selected_date and entry["date"] != selected_date:
            continue
        start, end = _interval(entry)
        portion = (end - start).total_seconds() / 60 / len(entry["categories"])
        dates.add(entry["date"])
        month = months.setdefault(entry["date"][:7], {"minutes": Counter(), "entries": 0})
        month["entries"] += 1
        for name in ([category] if category else entry["categories"]):
            month["minutes"][name] += portion
            minutes[name] += portion
            entries[name] += 1
    return minutes, entries, sorted(dates), months
