"""Persistent latest upload per analysis period, shared by this Flask instance."""
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


@contextmanager
def connect(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute('''CREATE TABLE IF NOT EXISTS uploads (
            period TEXT PRIMARY KEY, revision INTEGER NOT NULL,
            updated_at TEXT NOT NULL, filename TEXT NOT NULL,
            content BLOB NOT NULL, analysis TEXT NOT NULL)''')
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def save(path, content, data):
    with connect(path) as connection:
        connection.execute('BEGIN IMMEDIATE')
        revision = connection.execute('SELECT COALESCE(MAX(revision), 0) + 1 FROM uploads').fetchone()[0]
        result = dict(data, shared=True, shared_revision=revision,
                      shared_updated_at=datetime.now(timezone.utc).isoformat())
        connection.execute('''INSERT INTO uploads VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(period) DO UPDATE SET revision=excluded.revision,
            updated_at=excluded.updated_at, filename=excluded.filename,
            content=excluded.content, analysis=excluded.analysis''',
            (data['period'], revision, result['shared_updated_at'], data['filename'], content, json.dumps(result)))
    return result


def manifest(path):
    with connect(path) as connection:
        rows = connection.execute('SELECT period, revision, updated_at, filename FROM uploads ORDER BY revision DESC').fetchall()
    return {'latest_period': rows[0]['period'] if rows else None,
            'uploads': {row['period']: dict(row) for row in rows}}


def load(path, period):
    with connect(path) as connection:
        row = connection.execute('SELECT analysis, content, filename FROM uploads WHERE period=?', (period,)).fetchone()
    if not row:
        return None
    data = json.loads(row['analysis'])
    if any('note_sections' not in entry for entry in data['entries']):
        # Recover category boundaries from the retained CSV, never by splitting
        # the joined prose. Reads leave the stored analysis and revision intact.
        from analysis import parse_csv
        parsed = parse_csv(row['content'], period, row['filename'], include_notes=not data.get('is_demo', False))
        sections = {entry['id']: entry['note_sections'] for entry in parsed['entries']}
        for entry in data['entries']:
            if 'note_sections' not in entry:
                entry['note_sections'] = sections.get(entry['id'], [])
    return data
