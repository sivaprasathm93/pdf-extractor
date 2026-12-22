"""Draws synthetic bank statements and writes the rows they contain next to them.

All names, numbers and accounts are invented. The expected rows come from the data that
is drawn, never from the parser. Needs PyMuPDF and Pillow: pip install pymupdf pillow
"""
import datetime as dt
import io
import json
import random
from pathlib import Path

import fitz
from PIL import Image, ImageFilter

OUT = Path(__file__).parent / "fixtures"
W, H = 595, 842
WORDS = ["UPI/408812345678/Grocery Mart", "NEFT CR-ACME PAYROLL LTD-SALARY", "ATM WDL MG ROAD", "POS 4312XX9921 FUEL STOP",
         "IMPS-409911223344-RENT", "ACH D- INSURANCE CO-0099", "Cheque deposit", "BILLPAY ELECTRICITY BOARD", "INT.PD 01-01 TO 31-03",
         "Online transfer to savings", "TOTAL ENERGIES STATION 12", "Refund order 77812", "Coffee & Co", "EMI 12/36 LOAN 5521"]


def lakh(n):
    whole, frac = f"{n / 100:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    parts = []
    while head:
        parts.insert(0, head[-2:])
        head = head[:-2]
    return ",".join([*parts, tail]) + "." + frac


def west(n):
    return f"{n / 100:,.2f}"


def euro(n):
    return west(n).replace(",", "_").replace(".", ",").replace("_", ".")


def make_rows(seed, count, start, opening, step=2):
    """Amounts are in cents. Balances stay positive."""
    r = random.Random(seed)
    rows, bal, day = [], opening, start
    for _ in range(count):
        day += dt.timedelta(days=r.randint(0, step))
        amount = r.choice([r.randint(100, 99999), r.randint(100000, 9999999)])
        credit = amount >= bal or r.random() < 0.4
        bal += amount if credit else -amount
        rows.append({"date": day, "desc": r.choice(WORDS), "debit": None if credit else amount, "credit": amount if credit else None, "bal": bal})
    return rows


class Page:
    def __init__(self, doc, font="helv", size=8, width=W, height=H):
        self.p = doc.new_page(width=width, height=height)
        self.font, self.size = font, size

    def left(self, x, y, s, size=None, font=None):
        self.p.insert_text((x, y), s, fontsize=size or self.size, fontname=font or self.font)

    def right(self, x, y, s):
        self.left(x - fitz.get_text_length(s, self.font, self.size), y, s)

    def center(self, x, y, s, font=None):
        self.left(x - fitz.get_text_length(s, font or self.font, self.size) / 2, y, s, font=font)


def save(name, doc, rows, opening, balances=True, extra=None, **kw):
    expected = {
        "opening": opening / 100,
        "rows": [{"date": r["date"].isoformat(), "description": r["desc"], "debit": r["debit"] and r["debit"] / 100,
                  "credit": r["credit"] and r["credit"] / 100,
                  "balance": None if not balances or r.get("nobal") else r["bal"] / 100, "page": r.get("page", 1), **({"time": r["time"]} if "time" in r else {})} for r in rows],
        **(extra or {}),
    }
    doc.save(OUT / f"{name}.pdf", garbage=3, deflate=True, **kw)
    (OUT / f"{name}.json").write_text(json.dumps(expected, indent=1), encoding="utf-8")


def split_columns(name="split-columns", count=140, seed=1, **kw):
    """Withdrawal and deposit columns, wrapped text, centred headings, running titles, lakh grouping."""
    opening = 25_000_000
    rows = make_rows(seed, count, dt.date(2024, 4, 1), opening)
    doc, pg, y, n = fitz.open(), None, 0, 0
    for i, row in enumerate(rows):
        if pg is None or y > 740:
            pg, n = Page(doc), n + 1
            pg.left(40, 40, "EXAMPLE BANK LTD", 14)
            pg.left(40, 60, "MR TEST PERSON, 12 SAMPLE STREET, CHENNAI 600001")
            pg.left(40, 72, "Account No : 00001234567890   Branch : TEST BRANCH")
            pg.left(40, 84, "Statement From : 01/04/2024 To : 31/12/2024")
            for x, s in [(52, "Date"), (170, "Narration"), (300, "Chq./Ref.No."), (358, "Value Dt"), (420, "Withdrawal Amt."), (490, "Deposit Amt."), (548, "Closing Balance")]:
                pg.center(x, 110, s)
            pg.left(40, 815, f"Page {n}")
            pg.left(40, 800, "*Closing balance includes funds earmarked for hold. Contents of this statement will be considered correct.")
            y = 126
        d = row["date"].strftime("%d/%m/%y")
        pg.left(36, y, d)
        long = i % 3 == 0
        pg.left(75, y, row["desc"])
        pg.left(275, y, f"{100000000 + i * 7919}")
        pg.left(342, y, d)
        if row["debit"]:
            pg.right(440, y, lakh(row["debit"]))
        if row["credit"]:
            pg.right(508, y, lakh(row["credit"]))
        pg.right(575, y, lakh(row["bal"]))
        row["page"] = n
        if long:
            pg.left(75, y + 10, f"XX{i:04d}-BRANCH TRANSFER")
            row["desc"] += f" XX{i:04d}-BRANCH TRANSFER"
            y += 10
        y += 14
    y += 20
    pg.left(40, y, "STATEMENT SUMMARY :-")
    pg.left(40, y + 12, "Opening Balance      Dr Count      Cr Count      Debits      Credits      Closing Bal")
    save(name, doc, rows, opening, **kw)


def wrapped_dates():
    """Dates and headings broken over two lines, two date columns, no page heading repeats."""
    opening = 1_250_000
    rows = make_rows(2, 45, dt.date(2024, 1, 3), opening)
    doc, pg, y, n = fitz.open(), None, 0, 0
    for i, row in enumerate(rows):
        if pg is None or y > 770:
            pg, n = Page(doc), n + 1
            y = 40
            if n == 1:
                pg.left(40, 40, "Account Statement from 1 Jan 2024 to 31 Mar 2024", 10)
                for x, a, b in [(40, "Txn", "Date"), (85, "Value", "Date"), (130, "Description", ""), (290, "Ref No./Cheque", "No."), (375, "Debit", ""), (445, "Credit", ""), (515, "Balance", "")]:
                    pg.left(x, 70, a)
                    if b:
                        pg.left(x, 80, b)
                y = 100
        d = row["date"]
        for x in (40, 85):
            pg.left(x, y, f"{d.day} {d:%b}")
            pg.left(x, y + 9, f"{d.year}")
        first, _, rest = row["desc"].partition(" ")
        pg.left(130, y, first)
        if rest:
            pg.left(130, y + 9, rest)
        pg.left(290, y, f"TRF{7000 + i}")
        if row["debit"]:
            pg.right(425, y, lakh(row["debit"]))
        if row["credit"]:
            pg.right(495, y, lakh(row["credit"]))
        pg.right(570, y, lakh(row["bal"]))
        row["page"] = n
        y += 26
    save("wrapped-dates", doc, rows, opening)


def signed_amount_no_year():
    """MM/DD dates without a year, one signed amount, a period that crosses New Year."""
    opening = 512_345
    rows = make_rows(3, 40, dt.date(2023, 12, 12), opening, 1)
    doc = fitz.open()
    pg = Page(doc)
    pg.left(40, 40, "Sample National Bank", 14)
    pg.left(40, 58, "December 12, 2023 through January 25, 2024")
    pg.left(40, 80, "CHECKING SUMMARY")
    pg.left(40, 92, "Beginning Balance")
    pg.right(300, 92, "$" + west(opening))
    pg.left(40, 104, "Ending Balance")
    pg.right(300, 104, "$" + west(rows[-1]["bal"]))
    pg.left(40, 130, "TRANSACTION DETAIL", 10)
    for x, s in [(40, "DATE"), (90, "DESCRIPTION")]:
        pg.left(x, 146, s)
    pg.right(470, 146, "AMOUNT")
    pg.right(560, 146, "BALANCE")
    pg.left(90, 160, "Beginning Balance")
    pg.right(560, 160, "$" + west(opening))
    y = 174
    for row in rows:
        pg.left(40, y, row["date"].strftime("%m/%d"))
        pg.left(90, y, row["desc"])
        pg.right(470, y, west(row["credit"]) if row["credit"] else "-" + west(row["debit"]))
        pg.right(560, y, west(row["bal"]))
        y += 14
    pg.left(90, y, "Ending Balance")
    pg.right(560, y, "$" + west(rows[-1]["bal"]))
    save("signed-no-year", doc, rows, opening, extra={"dateOrder": "MDY"})


def day_groups():
    """The date and the balance appear once a day, and the figure sits on an entry's last line."""
    opening = 230_000
    rows = make_rows(4, 48, dt.date(2024, 5, 2), opening, 1)
    doc, pg, y, n, prev = fitz.open(), None, 0, 0, None
    for i, row in enumerate(rows):
        if pg is None or y > 740:
            if pg:
                pg.left(120, y, "BALANCE CARRIED FORWARD")
                pg.right(560, y, west(rows[i - 1]["bal"]))
            pg, n = Page(doc, size=9), n + 1
            pg.left(40, 40, "Your Bank Account details", 12)
            for x, s in [(40, "Date"), (85, "Payment type and details")]:
                pg.left(x, 70, s)
            pg.right(420, 70, "Paid out")
            pg.right(490, 70, "Paid in")
            pg.right(560, 70, "Balance")
            pg.left(120, 84, "BALANCE BROUGHT FORWARD")
            pg.right(560, 84, west(rows[i - 1]["bal"] if i else opening))
            y, prev = 98, None
        if row["date"] != prev:
            pg.left(40, y, row["date"].strftime("%d %b %y"))
            prev = row["date"]
        code = "CR" if row["credit"] else "VIS"
        pg.left(85, y, code)
        pg.left(120, y, row["desc"])
        if i % 2:
            pg.left(120, y + 11, "LONDON GB")
            row["desc"] += " LONDON GB"
            y += 11
        row["desc"] = f"{code} {row['desc']}"
        if row["debit"]:
            pg.right(420, y, west(row["debit"]))
        if row["credit"]:
            pg.right(490, y, west(row["credit"]))
        if i + 1 == len(rows) or rows[i + 1]["date"] != row["date"]:
            pg.right(560, y, west(row["bal"]))
        else:
            row["nobal"] = True
        row["page"] = n
        y += 11
    save("day-groups", doc, rows, opening)


def german_newest_first():
    opening = 804_410
    rows = make_rows(5, 35, dt.date(2024, 2, 1), opening)
    doc = fitz.open()
    pg = Page(doc)
    pg.left(40, 40, "Kontoauszug 01.02.2024 - 31.03.2024", 12)
    for x, s in [(40, "Buchungstag"), (100, "Wertstellung"), (165, "Verwendungszweck")]:
        pg.left(x, 70, s)
    pg.right(470, 70, "Betrag (EUR)")
    pg.right(560, 70, "Saldo (EUR)")
    y = 86
    shown = rows[::-1]
    for row in shown:
        pg.left(40, y, row["date"].strftime("%d.%m.%Y"))
        pg.left(100, y, row["date"].strftime("%d.%m.%Y"))
        pg.left(165, y, row["desc"])
        pg.right(470, y, euro(row["credit"]) if row["credit"] else euro(row["debit"]) + "-")
        pg.right(560, y, euro(row["bal"]))
        y += 14
    save("german-newest-first", doc, shown, opening)


def card_with_cr():
    """Card statement: no balance per row, money in marked CR."""
    rows = make_rows(6, 30, dt.date(2024, 6, 3), 90_000_000)
    due = 1_500_000
    doc = fitz.open()
    pg = Page(doc, size=9)
    pg.left(40, 40, "Credit Card Statement", 14)
    pg.left(40, 60, "Payment Due Date 20/07/2024    Minimum Amount Due 500.00")
    for x, s in [(40, "Date"), (120, "Transaction Details"), (330, "Merchant Category")]:
        pg.left(x, 90, s)
    pg.right(550, 90, "Amount (in Rs.)")
    y = 106
    cats = ["GROCERY", "FUEL", "TRAVEL"]
    for i, row in enumerate(rows):
        pg.left(40, y, row["date"].strftime("%d/%m/%Y"))
        pg.left(120, y, row["desc"])
        pg.left(330, y, cats[i % 3])
        pg.right(550, y, lakh(row["credit"]) + " CR" if row["credit"] else lakh(row["debit"]))
        y += 15
    save("card-cr", doc, rows, due, balances=False, extra={"skipOpening": True, "extras": ["Merchant Category"]})


SHOPS = ["SWIGGY BANGALORE", "AMAZON PAY INDIA PRIVA WWW.AMAZON.IN", "EMI RELIANCE DIGITAL CHENNAI", "INDIAN OIL CHENNAI", "BPPY CC PAYMENT DP0123456789", "VITAMIN C STORE MUMBAI"]


def card_purchases(seed, count, start):
    r = random.Random(seed)
    rows, day = [], start
    for _ in range(count):
        day += dt.timedelta(days=r.randint(0, 2))
        shop = r.choice(SHOPS)
        amount = r.randint(5000, 19999999)
        paid = shop.startswith("BPPY")
        rows.append({"date": day, "desc": shop, "debit": None if paid else amount, "credit": amount if paid else None, "bal": 0,
                     "time": f"{r.randint(0, 23):02d}:{r.randint(0, 59):02d}", "points": 0 if paid else amount // 15000 * 4})
    return rows


def hdfc_card(name="hdfc-card", drop=0, hide=None):
    """Current HDFC card layout: a bar after the date, the rupee sign as "C", credits marked "+"."""
    rows = card_purchases(21, 44, dt.date(2025, 9, 13))
    paid, spent = (sum(r[k] or 0 for r in rows) for k in ("credit", "debit"))
    previous = 13_537_199
    doc, n, y = fitz.open(), 1, 0
    pg = Page(doc)
    pg.left(30, 40, "Regalia Gold Credit Card Statement", 13)
    pg.left(30, 56, "HSN Code: 997113    HDFC Bank Credit Cards GSTIN: 33AAAAA0000A1Z0")
    pg.left(30, 80, "Billing Period")
    pg.left(110, 80, "13 Sep, 2025 - 12 Oct, 2025")
    pg.left(300, 80, "Statement Date")
    pg.left(400, 80, "12 Oct, 2025")
    pg.left(30, 110, "TOTAL AMOUNT DUE", font="hebo")
    pg.left(200, 110, "MINIMUM DUE", font="hebo")
    pg.left(350, 110, "DUE DATE", font="hebo")
    pg.left(30, 124, "C " + lakh(previous - paid + spent))
    pg.left(200, 124, "C 5,000.00")
    pg.left(350, 124, "01 Nov, 2025")
    for x, a, v in [(30, "PREVIOUS STATEMENT DUES", previous), (180, "PAYMENTS/CREDITS RECEIVED", paid), (330, "PURCHASES/DEBIT", spent), (450, "FINANCE CHARGES", 0)]:
        pg.left(x, 160, a)
        pg.left(x, 174, "C " + lakh(v))

    def head(y, title):
        pg.left(30, y, title, 11, "hebo")
        pg.left(30, y + 20, "DATE & TIME", font="hebo")
        pg.left(125, y + 20, "TRANSACTION DESCRIPTION", font="hebo")
        for x, s in [(405, "REWARDS"), (490, "AMOUNT"), (550, "PI")]:
            pg.left(x, y + 20 + drop, s, font="hebo")
        pg.left(30, y + 36 + drop, "TEST PERSON")
        return y + 54 + drop

    y = head(200, "Domestic Transactions")
    for i, row in enumerate(rows):
        if i == 38:
            pg.left(30, y + 6, "*Transaction time is in IST")
            y = head(y + 26, "International Transactions")
        elif y > 770:
            pg.left(270, 825, f"Page {n} of 3")
            pg, n = Page(doc), n + 1
            pg.left(30, 40, "Regalia Gold Credit Card Statement", 13)
            y = head(70, "Domestic Transactions")
        pg.left(30, y, f"{row['date']:%d/%m/%Y}| {row['time']}")
        pg.left(125, y, row["desc"])
        if i >= 38:
            pg.left(300, y, "USD 12.50")
            row["desc"] += " USD 12.50"
        if row["points"]:
            pg.left(410, y, f"+ {row['points']}")
        # The rupee sign is still there when the figure itself did not print.
        if i != hide:
            pg.right(530, y, lakh(row["debit"] or row["credit"]))
        width = fitz.get_text_length(lakh(row["debit"] or row["credit"]), "helv", 8)
        pg.left(530 - width - 9, y, "C")
        if row["credit"]:
            pg.left(530 - width - 18, y, "+")
        pg.left(552, y, "l")
        row["page"] = n
        y += 20
    pg.left(30, y + 10, "Eligible for EMI", 11, "hebo")
    pg.left(30, y + 26, "Convert your purchases to instalments. Offers valid till 31/12/2025 from C 2,500.00")
    pg.left(30, y + 50, "GST Summary", 11, "hebo")
    pg.left(30, y + 66, "INVOICE NO")
    pg.left(125, y + 66, "TOTAL AMOUNT")
    pg.left(30, y + 80, "AB12345")
    pg.left(125, y + 80, "C 0.00")
    save(name, doc, rows, previous, balances=False, extra={"extras": ["Time", "REWARDS"], "proved": True})


def hdfc_card_older():
    """HDFC card layout before 2025: date and time together, credits marked Cr."""
    rows = card_purchases(22, 30, dt.date(2023, 8, 12))
    doc = fitz.open()
    pg = Page(doc)
    pg.left(30, 40, "Regalia Credit Card Statement", 13)
    pg.left(30, 60, "Statement Date:12/09/2023")
    pg.left(30, 90, "Payment Due Date")
    pg.left(150, 90, "Total Dues")
    pg.left(270, 90, "Minimum Amount Due")
    pg.left(30, 104, "02/10/2023")
    pg.left(150, 104, "45,221.00")
    pg.left(270, 104, "2,270.00")
    pg.left(30, 130, "Domestic Transactions", 11)
    for x, s in [(30, "Date"), (130, "Transaction Description"), (380, "Feature Reward"), (490, "Amount (in Rs.)")]:
        pg.left(x, 146, s)
    pg.left(380, 155, "Points")
    pg.left(130, 170, "TEST PERSON")
    y = 184
    for row in rows:
        pg.left(30, y, f"{row['date']:%d/%m/%Y} {row['time']}:07")
        row["time"] += ":07"
        pg.left(130, y, row["desc"])
        if row["points"]:
            pg.right(420, y, str(row["points"]))
        pg.right(535, y, lakh(row["debit"] or row["credit"]))
        if row["credit"]:
            pg.left(539, y, "Cr")
        y += 15
    pg.left(30, y + 12, "Reward Points Summary", 11)
    save("hdfc-card-older", doc, rows, 0, balances=False, extra={"skipOpening": True, "extras": ["Time", "Feature Reward Points"]})


def hdfc_account():
    """HDFC savings layout: ruled columns, no row lines, narrations of two to four lines ending in a reference."""
    r = random.Random(31)
    rows, bal, day = [], 8_450_075, dt.date(2026, 1, 1)
    opening = bal
    for i in range(46):
        day += dt.timedelta(days=r.randint(0, 2))
        ref, amount, credit = str(r.randint(600000000000, 600999999999)), r.randint(1000, 900000), r.random() < 0.3
        value = f"{day:%d/%m/%Y}"
        text = [
            [f"IMPS-{ref}-TEST PERSON-HDFC-", "XXXXXXXX1234-RENT Value Dt", f"{value} Ref {ref}"],
            ["UPI-CORNER SHOP-CORNER@OKBANK-TEST", f"BRANCH-{ref}-PAY Value Dt {value} Ref", ref],
            ["ACH D- INSURANCE CO-0099123", f"Value Dt {value}"],
            ["POS 435584XXXXXX1234 FUEL STOP", "MG ROAD BANGALORE", f"Value Dt {value} Ref {ref}"],
            ["INTEREST PAID TILL 31-DEC-2025", f"Value Dt {value}"],
        ][i % 5]
        bal += amount if credit else -amount
        rows.append({"date": day, "desc": " ".join(text), "lines": text, "debit": None if credit else amount, "credit": amount if credit else None, "bal": bal})
    doc, pg, y, n = fitz.open(), None, 999, 0
    edges = [30, 85, 300, 375, 445, 515, 580]
    top = 0

    def close():
        for x in edges:
            pg.p.draw_line((x, top - 12), (x, y - 4))
        pg.p.draw_line((30, y - 4), (580, y - 4))

    for row in rows:
        if y + 11 * len(row["lines"]) > 770:
            if pg:
                close()
            pg, n = Page(doc), n + 1
            pg.left(30, 40, "HDFC BANK Ltd.", 12)
            pg.left(30, 60, "Statement of accounts")
            pg.left(30, 74, "From : 01/01/2026  To : 31/03/2026")
            pg.left(30, 820, "*Closing balance includes funds earmarked for hold and uncleared funds")
            top = y = 110
            pg.p.draw_line((30, top - 12), (580, top - 12))
            for x, s in zip(edges, ["Date", "Narration"]):
                pg.left(x + 3, y, s)
            for x, s in [(372, "Withdrawals"), (442, "Deposits"), (512, "Closing Balance")]:
                pg.right(x, y, s)
            y += 16
        pg.left(33, y, f"{row['date']:%d/%m/%Y}")
        for k, line in enumerate(row["lines"]):
            pg.left(88, y + 11 * k, line)
        pg.right(372, y, lakh(row["debit"]) if row["debit"] else "0.00")
        pg.right(442, y, lakh(row["credit"]) if row["credit"] else "0.00")
        pg.right(512, y, lakh(row["bal"]))
        row["page"] = n
        y += 11 * len(row["lines"]) + 5
    close()
    save("hdfc-account", doc, rows, opening)


def kotak_account(name="kotak-account", minus="", one_column=False):
    """Kotak layout: "01 Jan, 2026" dates, "+" on deposits and wrapped details in a ruled grid."""
    r = random.Random(32)
    rows, bal, day = [], 5_210_000, dt.date(2026, 1, 1)
    opening = bal
    for i in range(40):
        day += dt.timedelta(days=r.randint(0, 2))
        ref, amount, credit = str(r.randint(600000000000, 600999999999)), r.randint(1000, 700000), r.random() < 0.3
        lines = [[f"UPI/CORNER SHOP/{ref}/", "Payment from Phone"], ["PCD/1234/FUEL STOP/BANGALORE"], [f"Received IMPS-{ref}-TEST", "PERSON-KKBK"]][i % 3]
        bal += amount if credit else -amount
        rows.append({"date": day, "desc": " ".join(lines), "lines": lines, "ref": f"UPI-{ref}", "debit": None if credit else amount, "credit": amount if credit else None, "bal": bal})
    doc, pg, y, n = fitz.open(), None, 999, 0
    for i, row in enumerate(rows):
        if y > 750:
            pg, n = Page(doc), n + 1
            pg.left(30, 40, "Account Statement", 14)
            pg.left(30, 58, "01 Jan 2026 - 31 Mar 2026")
            pg.left(30, 820, f"Page {n} of 2")
            y = 90
            for x, s in [(30, "#"), (50, "Date"), (120, "Description"), (300, "Chq/Ref. No.")]:
                pg.left(x, y, s)
            for x, s in [(505, "Amount"), (570, "Balance")] if one_column else [(440, "Withdrawal (Dr.)"), (505, "Deposit (Cr.)"), (570, "Balance")]:
                pg.right(x, y, s)
            y += 18
            if n == 1:
                pg.left(120, y, "Opening Balance")
                pg.right(570, y, lakh(opening))
                y += 18
        pg.left(30, y, str(i + 1))
        pg.left(50, y, f"{row['date']:%d %b, %Y}")
        for k, line in enumerate(row["lines"]):
            pg.left(120, y + 10 * k, line)
        pg.left(300, y, row["ref"])
        if row["debit"]:
            pg.right(505 if one_column else 440, y, minus + lakh(row["debit"]))
        else:
            pg.right(505, y, "+" + lakh(row["credit"]))
        pg.right(570, y, lakh(row["bal"]))
        row["page"] = n
        pg.p.draw_line((30, y + 14), (570, y + 14), color=(0.8, 0.8, 0.8))
        y += 28
    save(name, doc, rows, opening)


def no_heading_fixed_width():
    """Printer-style text in a fixed-width font with no column headings."""
    opening = 7_700_000
    rows = make_rows(7, 40, dt.date(2024, 7, 1), opening)
    doc = fitz.open()
    pg = Page(doc, "cour", 8)
    pg.left(30, 40, "SAMPLE COOPERATIVE BANK        LEDGER EXTRACT")
    y = 70
    for row in rows:
        d = west(row["debit"]) if row["debit"] else ""
        c = west(row["credit"]) if row["credit"] else ""
        pg.left(30, y, f"{row['date']:%d-%m-%Y}  {row['desc']:<36}{d:>14}{c:>14}{west(row['bal']):>16}")
        y += 12
    save("no-heading-fixed", doc, rows, opening)


def marker_column_centred():
    """Separate Dr/Cr column, balance with a suffix, date centred beside a three-line text."""
    opening = 3_300_000
    rows = make_rows(8, 36, dt.date(2024, 8, 1), opening)
    doc, pg, y, n = fitz.open(), None, 0, 0
    for i, row in enumerate(rows):
        if pg is None or y > 760:
            pg, n = Page(doc), n + 1
            pg.left(40, 40, "Statement of account for the period 01-Aug-2024 to 30-Sep-2024")
            for x, s in [(40, "S.No"), (75, "Date"), (140, "Particulars"), (420, "Dr/Cr")]:
                pg.left(x, 70, s)
            pg.right(400, 70, "Amount")
            pg.right(545, 70, "Balance")
            y = 86
        lines = [row["desc"], f"REF {i:05d} TRANSFER", "BRANCH CODE 0042"]
        for k, s in enumerate(lines):
            pg.left(140, y + k * 9, s)
        row["desc"] = " ".join(lines)
        mid = y + 9
        pg.left(40, mid, str(i + 1))
        pg.left(75, mid, row["date"].strftime("%d-%b-%Y"))
        pg.right(400, mid, lakh(row["debit"] or row["credit"]))
        pg.left(425, mid, "CR" if row["credit"] else "DR")
        pg.right(545, mid, lakh(row["bal"]) + "Cr")
        row["page"] = n
        y += 36
    save("marker-column-centred", doc, rows, opening)


def unsigned_amount():
    """One amount without any sign, so only the balance tells the direction. Tight headings."""
    opening = 990_000
    rows = make_rows(9, 40, dt.date(2024, 9, 1), opening)
    doc = fitz.open()
    pg = Page(doc)
    pg.left(40, 50, "Opening Balance:")
    pg.right(200, 50, west(opening))
    pg.left(40, 80, "Date")
    pg.left(100, 80, "Details")
    pg.right(480, 80, "Amount")
    pg.right(520, 80, "Balance")
    y = 94
    for row in rows:
        pg.left(40, y, row["date"].strftime("%Y-%m-%d"))
        pg.left(100, y, row["desc"])
        pg.right(470, y, west(row["debit"] or row["credit"]))
        pg.right(540, y, west(row["bal"]))
        y += 14
    save("unsigned-amount", doc, rows, opening)


def landscape_rotated():
    """A landscape table stored on a portrait page with a rotation flag, plus a watermark."""
    opening = 1_000_000
    rows = make_rows(10, 25, dt.date(2024, 10, 1), opening)
    src = fitz.open()
    pg = Page(src, width=H, height=W, size=9)
    for x, s in [(40, "Transaction Date"), (150, "Transaction Remarks"), (420, "Cheque Number")]:
        pg.left(x, 60, s)
    pg.right(600, 60, "Withdrawal Amount (INR)")
    pg.right(710, 60, "Deposit Amount (INR)")
    pg.right(800, 60, "Balance (INR)")
    y = 76
    for row in rows:
        pg.left(40, y, row["date"].strftime("%d/%m/%Y"))
        pg.left(150, y, row["desc"])
        pg.left(420, y, "-")
        pg.right(600, y, lakh(row["debit"] or 0))
        pg.right(710, y, lakh(row["credit"] or 0))
        pg.right(800, y, lakh(row["bal"]))
        y += 16
    doc = fitz.open()
    page = doc.new_page(width=W, height=H)
    page.show_pdf_page(page.rect, src, 0, rotate=90)
    page.set_rotation(90)
    page.insert_text((200, 500), "SAMPLE COPY", fontsize=40, color=(0.9, 0.9, 0.9), morph=(fitz.Point(200, 500), fitz.Matrix(45)))
    save("landscape-rotated", doc, rows, opening)


def tampered():
    """One balance is wrong on purpose. The engine has to point at it."""
    opening = 500_000
    rows = make_rows(11, 20, dt.date(2024, 11, 1), opening)
    doc = fitz.open()
    pg = Page(doc)
    for x, s in [(40, "Date"), (100, "Description")]:
        pg.left(x, 60, s)
    for x, s in [(400, "Debit"), (470, "Credit"), (550, "Balance")]:
        pg.right(x, 60, s)
    pg.left(100, 74, "Opening Balance")
    pg.right(550, 74, west(opening))
    y = 88
    for i, row in enumerate(rows):
        if i == 9:
            row["bal"] += 100
        pg.left(40, y, row["date"].strftime("%d %B %Y"))
        pg.left(100 + 20, y, row["desc"])
        if row["debit"]:
            pg.right(400, y, west(row["debit"]))
        if row["credit"]:
            pg.right(470, y, west(row["credit"]))
        pg.right(550, y, west(row["bal"]))
        y += 14
    pg.left(100, y + 4, "Total")
    pg.right(400, y + 4, west(sum(r["debit"] or 0 for r in rows)))
    pg.right(470, y + 4, west(sum(r["credit"] or 0 for r in rows)))
    save("tampered", doc, rows, opening, extra={"mismatch": [9, 10]})


def scanned(name="scanned", tilt=0.0, blur=0.0, noise=0):
    """The same kind of table as a picture without a text layer, optionally tilted and dirty."""
    opening = 4_000_000
    rows = make_rows(12, 24, dt.date(2024, 3, 1), opening)
    src = fitz.open()
    pg = Page(src, size=10)
    pg.left(40, 40, "SAMPLE BANK STATEMENT", 14)
    for x, s in [(40, "Date"), (115, "Description")]:
        pg.left(x, 80, s)
    for x, s in [(390, "Debit"), (470, "Credit"), (555, "Balance")]:
        pg.right(x, 80, s)
    y = 100
    for row in rows:
        pg.left(40, y, row["date"].strftime("%d/%m/%Y"))
        pg.left(115, y, row["desc"])
        if row["debit"]:
            pg.right(390, y, west(row["debit"]))
        if row["credit"]:
            pg.right(470, y, west(row["credit"]))
        pg.right(555, y, west(row["bal"]))
        y += 20
    pix = src[0].get_pixmap(dpi=200, colorspace=fitz.csGRAY)
    image = Image.frombytes("L", (pix.width, pix.height), pix.samples)
    if tilt:
        image = image.rotate(tilt, resample=Image.Resampling.BICUBIC, fillcolor=250)
    if blur:
        image = image.filter(ImageFilter.GaussianBlur(blur))
    if noise:
        image = Image.blend(image, Image.effect_noise(image.size, noise), 0.12)
    data = io.BytesIO()
    image.save(data, "JPEG", quality=70)
    doc = fitz.open()
    page = doc.new_page(width=W, height=H)
    page.insert_image(page.rect, stream=data.getvalue())
    save(name, doc, rows, opening)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    split_columns()
    split_columns("password", 12, 13, encryption=fitz.PDF_ENCRYPT_AES_256, user_pw="test1234", owner_pw="owner1234")
    wrapped_dates()
    signed_amount_no_year()
    day_groups()
    german_newest_first()
    card_with_cr()
    hdfc_card()
    hdfc_card("hdfc-card-split-heading", drop=24)
    hdfc_card("hdfc-card-no-amount", hide=15)
    hdfc_card_older()
    hdfc_account()
    kotak_account()
    kotak_account("kotak-account-minus", "-")
    kotak_account("kotak-account-one-column", "-", one_column=True)
    kotak_account("kotak-account-plus-only", one_column=True)
    no_heading_fixed_width()
    marker_column_centred()
    unsigned_amount()
    landscape_rotated()
    tampered()
    scanned()
    scanned("scanned-tilted", tilt=1.2, blur=0.8, noise=60)
    print(len(list(OUT.glob("*.pdf"))), "statements written")
