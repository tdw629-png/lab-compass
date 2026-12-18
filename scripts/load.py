"""CSV → Supabase bulk-load 함수로 적재 (표 순서: labs 먼저, lab_items 마지막)"""
import csv, json, sys, time, urllib.request, urllib.error
from pathlib import Path

csv.field_size_limit(10**9)
URL = "https://fhlxrvdcauwvvumgcokp.supabase.co/functions/v1/bulk-load"
TOKEN = Path("/home/claude/migrate/.load_token").read_text().strip()
DIR = Path("/home/claude/migrate/csv")
ORDER = ["labs", "papers", "patents", "projects", "notices", "schools", "lab_items"]
JSONB = {"raw", "site_counts", "site_metrics"}
INT = {"source_table", "year", "end_year", "table_no", "item_table", "citation_count"}
BOOL = {"is_sample"}

def conv(col, v):
    if v == "": return None
    if col in JSONB: return json.loads(v)
    if col in INT: return int(v)
    if col in BOOL: return v == "True"
    return v

def post(table, rows):
    body = json.dumps({"table": table, "rows": rows}, ensure_ascii=False).encode()
    req = urllib.request.Request(URL, data=body, method="POST", headers={"Content-Type": "application/json", "x-load-token": TOKEN})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:300]
            if e.code in (500, 502, 503, 504, 546) and attempt < 3: time.sleep(3 * (attempt + 1)); continue
            raise SystemExit(f"{table}: HTTP {e.code} {msg}")
        except Exception as e:
            if attempt < 3: time.sleep(3 * (attempt + 1)); continue
            raise

only = sys.argv[1:] or ORDER
for table in only:
    with open(DIR / f"{table}.csv", encoding="utf-8") as f:
        rd = csv.reader(f); cols = next(rd)
        batch, total, size = [], 0, 0
        for row in rd:
            batch.append({c: conv(c, v) for c, v in zip(cols, row)}); size += sum(len(v) for v in row)
            if len(batch) >= 1000 or size > 1_500_000:
                post(table, batch); total += len(batch); batch, size = [], 0
        if batch: post(table, batch); total += len(batch)
    print(f"{table}: {total} rows", flush=True)
