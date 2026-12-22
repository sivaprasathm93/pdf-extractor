"""
Smoke tests for the PDF Extractor API.

Run with:  py -3.12 backend/test_api.py
(Deliberately dependency-free — no pytest needed.)

Builds a small password-protected PDF in memory and exercises the upload,
preview, export and analytics endpoints through Flask's test client.
"""

import io
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import fitz
import analytics
import app as backend


def make_encrypted_pdf(password="secret"):
    """A minimal statement-shaped PDF, encrypted with the given password."""
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 60), "Date        Narration        Withdrawals   Deposits   Closing Balance")
    page.insert_text((50, 80), "01/01/2026  UPI-TEST-PAYMENT   100.00                  900.00")
    data = doc.tobytes(
        encryption=fitz.PDF_ENCRYPT_AES_256,
        user_pw=password,
        owner_pw=password,
    )
    doc.close()
    return data


def upload(client, pdf, password=None, route="/api/preview-upload", filename="statement.pdf"):
    data = {"file": (io.BytesIO(pdf), filename)}
    if password is not None:
        data["password"] = password
    return client.post(route, data=data, content_type="multipart/form-data")


def file_id_from(preview_url):
    return preview_url.rstrip("/").split("/")[-1]


def use_throwaway_analytics_db():
    """Point analytics at a temp DB so a test run never touches real counters.

    To run against Postgres, set TEST_DATABASE_URL to an empty database. DATABASE_URL
    itself is ignored, because it may be the real one.
    """
    analytics.DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "")
    analytics.DB_PATH = os.path.join(tempfile.gettempdir(), f"analytics-test-{os.getpid()}.db")
    return analytics.DB_PATH


def main():
    pdf = make_encrypted_pdf()
    analytics_db = use_throwaway_analytics_db()
    client = backend.app.test_client()
    checks = []

    def check(name, condition):
        checks.append((name, bool(condition)))
        print(f"{'PASS' if condition else 'FAIL'}: {name}")

    # ── Password handling ────────────────────────────────────────────────
    check("encrypted upload without a password asks for one",
          upload(client, pdf).get_json().get("password_required") is True)
    check("wrong password is rejected",
          upload(client, pdf, "wrong").get_json().get("password_required") is True)

    body = upload(client, pdf, "secret").get_json()
    check("correct password succeeds", body.get("success"))
    fid = file_id_from(body["preview_url"])
    check("preview URL carries a per-upload id", len(fid) == 32)

    # ── Preview isolation ───────────────────────────────────────────────
    resp = client.get(f"/api/preview/{fid}")
    served_encrypted = True
    if resp.status_code == 200:
        served = fitz.open(stream=resp.data, filetype="pdf")
        served_encrypted = served.is_encrypted
        served.close()
    check("served preview opens without a password", resp.status_code == 200 and not served_encrypted)

    check("invalid and traversal ids return 404",
          all(client.get(f"/api/preview/{bad}").status_code == 404
              for bad in ["../../etc/passwd", "preview", "x" * 32, "../statement"]))

    ids = [file_id_from(upload(client, pdf, "secret").get_json()["preview_url"]) for _ in range(2)]
    check("concurrent uploads stay isolated",
          ids[0] != ids[1] and all(client.get(f"/api/preview/{i}").status_code == 200 for i in ids))

    # ── Upload validation ───────────────────────────────────────────────
    check("a non-PDF filename is rejected",
          upload(client, pdf, filename="statement.txt").status_code == 400)
    check("a request with no file is rejected",
          client.post("/api/preview-upload", data={}).status_code == 400)

    original_limit = backend.app.config["MAX_CONTENT_LENGTH"]
    backend.app.config["MAX_CONTENT_LENGTH"] = 512
    resp = upload(client, pdf, "secret")
    check("an oversized upload returns a JSON 413",
          resp.status_code == 413 and "error" in resp.get_json())
    backend.app.config["MAX_CONTENT_LENGTH"] = original_limit

    # ── Extraction and export ───────────────────────────────────────────
    body = upload(client, pdf, "secret", route="/api/upload").get_json()
    check("upload extracts transactions", body.get("success") and body.get("count", 0) > 0)
    check("upload returns a preview URL, so previewing needs no second upload",
          client.get(f"/api/preview/{file_id_from(body['preview_url'])}").status_code == 200)

    # If the unlocked copy can't be written, /api/preview would serve the still
    # encrypted original and the pane would render blank. The URL must be omitted
    # so the frontend falls back to /api/preview-upload and can report the problem.
    original_save = backend.save_decrypted_copy
    backend.save_decrypted_copy = lambda *a, **kw: (_ for _ in ()).throw(OSError("disk full"))
    body = upload(client, pdf, "secret", route="/api/upload").get_json()
    check("a failed decrypt still extracts but offers no preview URL",
          body.get("success") and "preview_url" not in body)
    backend.save_decrypted_copy = original_save

    resp = client.post("/api/export", json={"transactions": [{
        "date": "01/01/2026", "details": "UPI-TEST", "cheque": "",
        "debit": "100.00", "credit": "", "balance": "900.00",
    }]})
    check("export returns an xlsx file", resp.status_code == 200 and resp.data[:2] == b"PK")

    # ── Text-fallback parser ────────────────────────────────────────────
    # Indented lines must parse the same as flush-left ones: the date offset is
    # taken from the stripped line, so slicing the raw line would cut into the
    # date itself and leak a fragment such as "026" into the amount columns.
    page_text = (
        "Date  Narration  Debit  Credit  Balance\n"
        "      01 Jan, 2026 UPI-COFFEE-SHOP 150.00 8,500.00\n"
    )
    txns = backend.extract_from_text(page_text)
    check("indented text lines parse into one clean transaction",
          len(txns) == 1 and txns[0]["debit"] == "150.00"
          and txns[0]["balance"] == "8,500.00"
          and txns[0]["details"] == "UPI-COFFEE-SHOP")

    # ── Debug endpoint gating ───────────────────────────────────────────
    check("debug endpoint is off by default",
          upload(client, pdf, "secret", route="/api/debug").status_code == 404)

    backend.DEBUG_ENDPOINT_ENABLED = True
    body = upload(client, pdf, "secret", route="/api/debug").get_json()
    check("debug endpoint reports page contents when enabled",
          isinstance(body.get("pages"), list) and len(body["pages"]) == 1)
    backend.DEBUG_ENDPOINT_ENABLED = False

    # ── Analytics ───────────────────────────────────────────────────────
    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(
            lambda _: backend.app.test_client().post("/api/track", json={"event": "preview_click"}).status_code, range(8)))
    check("events arriving together at an empty database are all kept",
          codes == [200] * 8 and analytics.get_stats()["preview_click"] == 8)

    resp = client.post("/api/track", json={"event": "page_visit"}).get_json()
    check("track returns the updated totals", resp.get("stats", {}).get("page_visit", 0) > 0)
    check("an unknown event name is rejected",
          client.post("/api/track", json={"event": "evil"}).status_code == 400)

    # One visitor through two different proxies, and another one.
    for event, chain in [("page_visit", "203.0.113.5, 10.0.0.1"), ("read_ok", "203.0.113.5, 10.0.0.2"),
                         ("read_doubt", "203.0.113.9")]:
        client.post("/api/track", json={"event": event}, headers={"X-Forwarded-For": chain})
    with analytics._connect() as conn:
        analytics._run(conn, "INSERT INTO events (event_type, timestamp, ip_address) VALUES (?, ?, ?)",
                       ("read_none", "2020-01-01T00:00:00+00:00", "203.0.113.7"))
    check("the public totals leave out how readings ended",
          set(client.get("/api/analytics").get_json()) == {*analytics.PUBLIC_EVENTS, "total_events"})

    os.environ.pop("ANALYTICS_TOKEN", None)
    check("events endpoint disabled without a configured token",
          client.get("/api/analytics/events").status_code == 403)

    check("summary is closed without a configured token",
          client.get("/api/analytics/summary", headers={"Authorization": "Bearer "}).status_code == 403)

    os.environ["ANALYTICS_TOKEN"] = "test-token"
    owner = {"Authorization": "Bearer test-token"}
    check("summary rejects a wrong token, in any alphabet",
          all(client.get("/api/analytics/summary", headers={"Authorization": f"Bearer {t}"}).status_code == 403
              for t in ["wrong", "clé"]))
    summary = client.get("/api/analytics/summary?days=7", headers=owner).get_json()
    check("summary counts each visitor once, whatever the proxies",
          summary["visitors"] == 3 and summary["days"][0]["visitors"] == 3)
    check("summary counts how readings ended, per day",
          len(summary["days"]) == 1 and summary["days"][0]["read_ok"] == 1 and summary["totals"]["read_doubt"] == 1)
    check("summary leaves out older days but knows the first one",
          summary["totals"]["read_none"] == 0 and summary["since"] == "2020-01-01")
    check("summary says whether the counts are permanent",
          summary["permanent"] is bool(analytics.DATABASE_URL))
    check("events endpoint accepts the correct bearer token",
          client.get("/api/analytics/events",
                     headers={"Authorization": "Bearer test-token"}).status_code == 200)
    check("events endpoint rejects a wrong bearer token",
          client.get("/api/analytics/events",
                     headers={"Authorization": "Bearer wrong"}).status_code == 403)
    os.environ.pop("ANALYTICS_TOKEN", None)

    check("health check responds", client.get("/health").get_json() == {"status": "ok"})

    # The upload directory must be the same in every process. Under gunicorn each
    # worker imports app.py separately, so a per-process dir (e.g. tempfile.mkdtemp())
    # makes /api/preview/<id> miss whenever the GET lands on another worker.
    other_process_folder = subprocess.run(
        [sys.executable, "-c",
         f"import sys; sys.path.insert(0, r'{os.path.dirname(os.path.abspath(__file__))}');"
         " import app; print(app.UPLOAD_FOLDER)"],
        capture_output=True, text=True,
    ).stdout.strip().splitlines()[-1]
    check("upload directory is shared across worker processes",
          other_process_folder == backend.UPLOAD_FOLDER)

    if os.path.exists(analytics_db):
        os.remove(analytics_db)

    failed = [name for name, ok in checks if not ok]
    print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed")
    if failed:
        print("Failed: " + ", ".join(failed))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
