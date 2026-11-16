"""
analytics.py — Lightweight event tracking using SQLite.
Tracks page visits, extract clicks, export clicks and preview clicks.

The database is a single local file, so these counters are per-instance and do
not survive a host that gives the service an ephemeral filesystem (Render's free
tier, for example, resets it on every deploy).
"""

import sqlite3
import os
from contextlib import contextmanager
from datetime import datetime, timezone

DB_PATH = os.path.join(os.path.dirname(__file__), "analytics.db")

EVENT_TYPES = ("page_visit", "extract_click", "export_click", "preview_click")


@contextmanager
def _connect():
    """Open a connection, commit on success, and always close it.

    `with sqlite3.connect(...)` alone commits but leaks the connection, which
    matters here because every request opens its own.
    """
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    """Create the analytics table if it doesn't exist."""
    with _connect() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                ip_address TEXT,
                user_agent TEXT
            )
        """)
        # get_stats() groups by event_type on every page load.
        conn.execute("CREATE INDEX IF NOT EXISTS idx_events_type ON events (event_type)")


def track_event(event_type: str, ip_address: str = None, user_agent: str = None):
    """Record a single analytics event."""
    with _connect() as conn:
        conn.execute(
            "INSERT INTO events (event_type, timestamp, ip_address, user_agent) VALUES (?, ?, ?, ?)",
            (event_type, datetime.now(timezone.utc).isoformat(), ip_address, user_agent),
        )


def get_stats() -> dict:
    """Return aggregate counts for each event type, zero-filled."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT event_type, COUNT(*) AS count FROM events GROUP BY event_type"
        ).fetchall()

    counts = {row["event_type"]: row["count"] for row in rows}
    stats = {event: counts.get(event, 0) for event in EVENT_TYPES}
    stats["total_events"] = sum(counts.values())
    return stats


def get_recent_events(limit: int = 50) -> list:
    """Return the most recent events, newest first."""
    with _connect() as conn:
        rows = conn.execute(
            "SELECT event_type, timestamp, ip_address FROM events ORDER BY id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [dict(row) for row in rows]


# Initialize DB on import
init_db()
