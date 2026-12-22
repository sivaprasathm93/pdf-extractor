"""
analytics.py — Counts how the app is used: visits, readings and how they ended.

Events are kept in Postgres when DATABASE_URL is set. Without it they go to a local
SQLite file, which is fine for development but does not survive a host that gives the
service an ephemeral filesystem (Render's free tier wipes it on every restart).
"""

import sqlite3
import os
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

DB_PATH = os.path.join(os.path.dirname(__file__), "analytics.db")
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()

# Shown to everyone in the footer.
PUBLIC_EVENTS = ("page_visit", "extract_click", "export_click", "preview_click")

# The whole vocabulary. An event is only ever one of these names, so nothing from a
# statement can be sent along with it.
EVENT_TYPES = PUBLIC_EVENTS + (
    "read_ok",         # the rows add up
    "read_doubt",      # some rows need checking
    "read_unchecked",  # nothing printed to check the rows against
    "read_none",       # no table was found
    "read_failed",     # the file could not be read
    "scan",            # at least one page was read as a picture
    "locked",          # the file asked for a password
    "columns_open",    # someone looked at the columns screen
    "upload_click",    # someone sent the file to the server reader
)

# The database whose table is known to exist, so it is only created once per process.
_ready_for = None


@contextmanager
def _connect():
    """Open a connection, commit on success, and always close it."""
    global _ready_for
    if DATABASE_URL:
        # Imported here so that local development does not need the driver.
        import psycopg
        from psycopg.rows import dict_row

        # Hosted databases often sit behind a pooler, which prepared statements can break.
        conn = psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=5, prepare_threshold=None)
    else:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
    try:
        if _ready_for != (DATABASE_URL or DB_PATH):
            _create_table(conn)
            _ready_for = DATABASE_URL or DB_PATH
        yield conn
        conn.commit()
    finally:
        conn.close()


def _create_table(conn):
    if DATABASE_URL:
        # IF NOT EXISTS does not stop two first visitors from creating it at once. The
        # number only has to be the same everywhere; the lock ends with the commit below.
        conn.execute("SELECT pg_advisory_xact_lock(7304518)")
    key = "BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY" if DATABASE_URL else "INTEGER PRIMARY KEY AUTOINCREMENT"
    conn.execute(f"""
        CREATE TABLE IF NOT EXISTS events (
            id {key},
            event_type TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            ip_address TEXT,
            user_agent TEXT
        )
    """)
    # get_stats() groups by event_type on every page load.
    conn.execute("CREATE INDEX IF NOT EXISTS idx_events_type ON events (event_type)")
    conn.commit()


def _run(conn, sql, values=()):
    """Run a query written with ? for each value, which Postgres spells %s."""
    return conn.execute(sql.replace("?", "%s") if DATABASE_URL else sql, values)


def track_event(event_type: str, ip_address: str = None, user_agent: str = None):
    """Record a single analytics event."""
    with _connect() as conn:
        _run(
            conn,
            "INSERT INTO events (event_type, timestamp, ip_address, user_agent) VALUES (?, ?, ?, ?)",
            (event_type, datetime.now(timezone.utc).isoformat(), ip_address, user_agent),
        )


def get_stats() -> dict:
    """Return the counts everyone may see, zero-filled."""
    with _connect() as conn:
        rows = _run(conn, "SELECT event_type, COUNT(*) AS count FROM events GROUP BY event_type").fetchall()

    counts = {row["event_type"]: row["count"] for row in rows}
    stats = {event: counts.get(event, 0) for event in PUBLIC_EVENTS}
    stats["total_events"] = sum(stats.values())
    return stats


def get_summary(days: int) -> dict:
    """Return every count per day (UTC) for the last `days` days, newest first.

    Visitors are told apart by IP address, so people behind one address count once.
    """
    since = (datetime.now(timezone.utc) - timedelta(days=days - 1)).date().isoformat()
    with _connect() as conn:
        counts = _run(
            conn,
            "SELECT substr(timestamp, 1, 10) AS day, event_type, COUNT(*) AS count FROM events "
            "WHERE timestamp >= ? GROUP BY substr(timestamp, 1, 10), event_type",
            (since,),
        ).fetchall()
        visitors = _run(
            conn,
            "SELECT substr(timestamp, 1, 10) AS day, COUNT(DISTINCT ip_address) AS count FROM events "
            "WHERE timestamp >= ? GROUP BY substr(timestamp, 1, 10)",
            (since,),
        ).fetchall()
        overall = _run(
            conn, "SELECT COUNT(DISTINCT ip_address) AS count FROM events WHERE timestamp >= ?", (since,)
        ).fetchone()
        first = _run(conn, "SELECT MIN(timestamp) AS first FROM events").fetchone()["first"]

    by_day = {row["day"]: {"day": row["day"], "visitors": row["count"], **dict.fromkeys(EVENT_TYPES, 0)} for row in visitors}
    totals = dict.fromkeys(EVENT_TYPES, 0)
    for row in counts:
        by_day[row["day"]][row["event_type"]] = row["count"]
        totals[row["event_type"]] = totals.get(row["event_type"], 0) + row["count"]
    return {
        "permanent": bool(DATABASE_URL),
        "since": first and first[:10],
        "visitors": overall["count"],
        "totals": totals,
        "days": sorted(by_day.values(), key=lambda d: d["day"], reverse=True),
    }


def get_recent_events(limit: int = 50) -> list:
    """Return the most recent events, newest first."""
    with _connect() as conn:
        rows = _run(
            conn,
            "SELECT event_type, timestamp, ip_address FROM events ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]
