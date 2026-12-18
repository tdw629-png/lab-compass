"""사이트 JSON → Supabase 테이블 CSV (labs, papers, patents, projects, notices, schools, lab_items)"""
import csv, json, re, sys
from pathlib import Path

src, outdir = Path(sys.argv[1]), Path(sys.argv[2])
outdir.mkdir(parents=True, exist_ok=True)
d = json.loads(src.read_text())
T = {int(k): v for k, v in d["tables"].items()}
HDR = {m["t"]: m["headers"] for m in d["meta"]}

def txt(v):
    if v is None: return None
    if isinstance(v, dict): return v.get("v")
    s = str(v).strip()
    return s or None

def url(v):
    return v.get("url") if isinstance(v, dict) else None

def year(v):
    if v is None: return None
    m = re.search(r"(19|20)\d{2}", str(v))
    return int(m.group(0)) if m else None

def end_year(text):
    if not text: return None
    ys = re.findall(r"(?:19|20)\d{2}", str(text))
    return int(ys[-1]) if len(ys) >= 2 else None

def dates(text):
    if not text: return None, None
    m = re.findall(r"((?:19|20)\d{2})[-.](\d{1,2})(?:[-.](\d{1,2}))?", str(text))
    def mk(t, end=False):
        y, mo, da = int(t[0]), int(t[1]), int(t[2]) if t[2] else (28 if end else 1)
        if not (1 <= mo <= 12): return None
        da = min(max(da, 1), 28 if mo == 2 else 30 if mo in (4, 6, 9, 11) else 31)
        return f"{y:04d}-{mo:02d}-{da:02d}"
    if len(m) >= 2:
        s, e = mk(m[0]), mk(m[-1], True)
        if s and e and e < s: return None, None
        return s, e
    return None, None

def doi(v):
    m = re.search(r"10\.\d{4,9}/\S+", txt(v) or "")
    return m.group(0).rstrip(".,;") if m else None

def J(v): return json.dumps(v, ensure_ascii=False)

def writer(name, cols):
    f = open(outdir / f"{name}.csv", "w", newline="", encoding="utf-8")
    w = csv.writer(f)
    w.writerow(cols)
    return f, w

counts = {}

# ---------- labs (7, 11) ----------
metrics = d["metrics"]
f, w = writer("labs", ["key","source_table","university","name","department","lab_name","research_topic","email","phone","profile_label","profile_url","source_label","source_url","note","site_counts","site_metrics","duplicate_of","raw"])
lab_keys = set()
for r in T[7]:
    x = r["row"]
    if not txt(x[1]) or not txt(x[0]): continue
    lab_keys.add(r["key"])
    w.writerow([r["key"], 7, txt(x[0]), txt(x[1]), txt(x[2]), txt(x[3]), txt(x[4]), txt(x[5]), txt(x[6]),
                txt(x[7]), url(x[7]), txt(x[8]), url(x[8]), txt(x[9]),
                J({"papers": x[10], "patents": x[11], "projects": x[12], "reports": x[13]}),
                J(metrics.get(r["key"])) if metrics.get(r["key"]) else None,
                d["flags"].get(r["key"], {}).get("duplicateOf"), J(x)])
for r in T[11]:  # 대학, 학과, 교수, 연구실, 연구 주제, 소개, 출처
    x = r["row"]
    if not txt(x[2]): continue
    lab_keys.add(r["key"])
    w.writerow([r["key"], 11, txt(x[0]), txt(x[2]), txt(x[1]), txt(x[3]), txt(x[4]), None, None,
                None, None, txt(x[6]), url(x[6]), txt(x[5]), None, None,
                d["flags"].get(r["key"], {}).get("duplicateOf"), J(x)])
f.close(); counts["labs"] = len(lab_keys)

# ---------- papers (12, 13, 연결된 대형 표) ----------
f, w = writer("papers", ["paper_id","title","year","venue","citation_count","doi","url","university","author_name","doc_id","source_label","table_no","source","is_sample","raw"])
paper_keys = set()
for r in T[12]:  # 대학, 교수, 연도, 제목, 학술지, DOI, 문헌 ID, 출처
    x = r["row"]
    if not txt(x[3]): continue
    paper_keys.add(r["key"])
    w.writerow([r["key"], txt(x[3]), year(x[2]), txt(x[4]), 0, doi(x[5]), url(x[7]) or (f"https://doi.org/{doi(x[5])}" if doi(x[5]) else None),
                txt(x[0]), txt(x[1]), txt(x[6]), txt(x[7]), 12, "labcompass", False, J(x)])
for r in T[13]:  # 발행연도, 대학, 교수, 논문명, 학술지 등, 출처
    x = r["row"]
    if not txt(x[3]): continue
    paper_keys.add(r["key"])
    w.writerow([r["key"], txt(x[3]), year(x[0]), txt(x[4]), 0, None, url(x[5]), txt(x[1]), txt(x[2]), None, txt(x[5]), 13, "labcompass", False, J(x)])
for k, x in d["bigRows"].items():
    t = int(k.split("-")[0]); h = HDR[t]
    g = lambda name: x[h.index(name)] if name in h and h.index(name) < len(x) else None
    title = g("논문명")
    if not title: continue
    paper_keys.add(k)
    dv = g("DOI")
    w.writerow([k, title, year(g("발행연도") or g("발행일")), g("학술지"), 0, dv or None, f"https://doi.org/{dv}" if dv else None,
                g("소속 대학"), g("소속별 저자"), None, None, t, "labcompass", False, J(dict(zip(h, x))) ])
f.close(); counts["papers"] = len(paper_keys)

# ---------- patents (15, 16) ----------
f, w = writer("patents", ["row_key","title","year","university","inventor","applicant","number_info","evidence","url","status","application_date","table_no","source","is_sample","raw"])
patent_keys = set()
def pstatus(s):
    s = s or ""
    return "등록" if "등록" in s else "출원" if "출원" in s else None
for r in T[15]:  # 대학, 교수, 연도, 명칭, 출원인, 번호·구분, 근거, 원문
    x = r["row"]
    if not txt(x[3]): continue
    patent_keys.add(r["key"])
    w.writerow([r["key"], txt(x[3]), year(x[2]), txt(x[0]), txt(x[1]), txt(x[4]), txt(x[5]), txt(x[6]), url(x[7]), pstatus(txt(x[5])), None, 15, "labcompass", False, J(x)])
for r in T[16]:  # 기준 연도, 출원인, 기관 구분, 발명자, 명칭, 구분과 날짜, 관련 번호, 출처
    x = r["row"]
    if not txt(x[4]): continue
    patent_keys.add(r["key"])
    m = re.search(r"(?:19|20)\d{2}-\d{2}-\d{2}", txt(x[5]) or "")
    w.writerow([r["key"], txt(x[4]), year(x[0]), None, txt(x[3]), txt(x[1]), txt(x[6]), txt(x[2]), url(x[7]), pstatus(txt(x[5])), m.group(0) if m else None, 16, "labcompass", False, J(x)])
f.close(); counts["patents"] = len(patent_keys)

# ---------- projects (17, 18) ----------
f, w = writer("projects", ["row_key","title","kind","year","end_year","start_date","end_date","university","participant","agency","project_type","period_text","status_note","url","table_no","source","is_sample","raw"])
project_keys = set()
for r in T[17]:  # 대학, 교수, 종류, 연도, 명칭, 관련 기관, 기간 및 역할, 기간 비교, 원문
    x = r["row"]
    if not txt(x[4]): continue
    project_keys.add(r["key"])
    s, e = dates(txt(x[6]))
    w.writerow([r["key"], txt(x[4]), txt(x[2]), year(x[3]), end_year(txt(x[6])) or (int(e[:4]) if e else None), s, e, txt(x[0]), txt(x[1]), txt(x[5]), None,
                txt(x[6]), txt(x[7]), url(x[8]), 17, "labcompass", False, J(x)])
for r in T[18]:  # 시작 연도, 대학, 참여자, 과제명, 기간 및 역할, 기준일 상태, 지원처, 출처
    x = r["row"]
    if not txt(x[3]): continue
    project_keys.add(r["key"])
    s, e = dates(txt(x[4]))
    sup = txt(x[6]) or ""
    ptype = "national" if ("정부" in sup or "공공" in sup) else "industry" if ("기업" in sup or "산업" in sup or "민간" in sup) else None
    w.writerow([r["key"], txt(x[3]), "과제", year(x[0]), end_year(txt(x[4])) or (int(e[:4]) if e else None), s, e, txt(x[1]), txt(x[2]), sup or None, ptype,
                txt(x[4]), txt(x[5]), url(x[7]), 18, "labcompass", False, J(x)])
f.close(); counts["projects"] = len(project_keys)

# ---------- notices (2, 3) ----------
f, w = writer("notices", ["key","kind","university","target","deadline","status","lab_name","professor","department","detail","field","contact","title","posted","url","raw"])
notice_keys = set()
for t, kind in ((2, "deadline"), (3, "rolling")):
    for r in T[t]:
        x = r["row"]; notice_keys.add(r["key"])
        w.writerow([r["key"], kind] + [txt(v) for v in x[:12]] + [url(x[12]), J(x)])
f.close(); counts["notices"] = len(notice_keys)

# ---------- schools (6) ----------
f, w = writer("schools", ["key","name","campus","region","category","school_type","founding","phone","homepage","address","code","raw"])
for r in T[6]:
    x = r["row"]
    w.writerow([r["key"], txt(x[0]), txt(x[1]), txt(x[2]), txt(x[3]), txt(x[4]), txt(x[5]), txt(x[6]), url(x[8]), txt(x[11]), txt(x[12]), J(x)])
f.close(); counts["schools"] = len(T[6])

# ---------- lab_items ----------
f, w = writer("lab_items", ["lab_key","item_key","item_table","kind"])
n = 0; skipped = 0
for lab, items in d["labLinks"].items():
    if lab not in lab_keys: continue
    for k in items:
        t = int(k.split("-")[0])
        if k in paper_keys: kind = "paper"
        elif k in patent_keys: kind = "patent"
        elif k in project_keys: kind = "project"
        elif k in notice_keys: kind = "notice"
        elif t in (12, 13, 15, 16, 17, 18) or t >= 22: skipped += 1; continue  # 원본 행이 비어 있는 연결
        else: kind = "other"
        w.writerow([lab, k, t, kind]); n += 1
f.close(); counts["lab_items"] = n; counts["lab_items_skipped_empty"] = skipped
print(json.dumps(counts, ensure_ascii=False))
