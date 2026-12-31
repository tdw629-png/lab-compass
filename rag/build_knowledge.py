#!/usr/bin/env python3
"""rag/documents/*.md → rag/knowledge.json. 표준 라이브러리만 사용.
실행: python3 rag/build_knowledge.py   (--check: 파일을 쓰지 않고 검사만)
- '##' 제목 하나가 청크 하나. MAX자를 넘으면 문단 단위로 나눔
- 출처(source: 파일::문구)의 문구가 실제 파일에 있는지 확인하고, 없으면 실패
- 이메일·전화번호·API 키 모양이 있으면 실패"""
import hashlib, json, pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
RAG = ROOT / "rag"
MAX = 700
BASE = {"repository": "tdw629-png/lab-compass", "commit": "4cdc610", "verified_on": "2026-12-31"}
ACCESS = {"public": "누구나", "admin": "관리자만"}
SECRET = {"이메일": r"[\w.+-]+@[\w-]+\.[\w.-]+", "전화번호": r"(?<!\d)0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}(?!\d)",
          "주민등록번호": r"(?<!\d)\d{6}-[1-4]\d{6}(?!\d)", "키": r"AIza[\w-]{20,}|sb_(publishable|secret)_\w+|eyJ[\w-]{20,}\.|sk-[\w-]{16,}|gh[pousr]_\w{20,}"}
errors, cache = [], {}

def read(path):
    if path not in cache:
        f = ROOT / path
        cache[path] = f.read_text(encoding="utf-8") if f.is_file() else None
    return cache[path]

def split(text):
    out, cur = [], ""
    for p in text.split("\n\n"):
        if cur and len(cur) + len(p) + 2 > MAX:
            out.append(cur); cur = p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    return out + [cur]

docs, chunks = [], []
for f in sorted((RAG / "documents").glob("*.md")):
    raw = f.read_text(encoding="utf-8")
    for name, rx in SECRET.items():
        if re.search(rx, raw): errors.append(f"{f.name}: {name} 모양이 있음")
    head, body = re.match(r"---\n(.*?)\n---\n(.*)", raw, re.S).groups()
    meta = dict(l.split(": ", 1) for l in head.splitlines())
    if meta["access"] not in ACCESS: errors.append(f"{f.name}: access 값 오류")
    n, files = 0, []
    for sec in re.split(r"^## ", body, flags=re.M)[1:]:
        title, rest = sec.split("\n", 1)
        note = re.match(r"\s*<!--(.*?)-->\s*", rest, re.S)
        if not note: errors.append(f"{f.name} > {title}: 메타데이터 없음"); continue
        info = [l.strip().split(": ", 1) for l in note[1].strip().splitlines()]
        one = {k: v for k, v in info if k != "source"}
        sources = []
        for v in (v for k, v in info if k == "source"):
            path, mark = v.split("::", 1)
            if read(path) is None: errors.append(f"{title}: 파일 없음 {path}")
            elif mark not in read(path): errors.append(f"{title}: 출처 문구 없음 {v}")
            sources.append({"file": path, "evidence": mark})
            if path not in files: files.append(path)
        status = one.get("status")
        if status not in ("verified", "needs_confirmation"): errors.append(f"{title}: status 오류")
        if status == "verified" and not sources: errors.append(f"{title}: 출처 없음")
        parts = split(rest[note.end():].strip())
        for i, text in enumerate(parts):
            n += 1
            chunks.append({"id": f"{meta['id']}#{n:03d}", "doc_id": meta["id"], "doc_title": meta["title"], "section": title.strip(),
                "part": f"{i + 1}/{len(parts)}", "text": text, "embedding_text": f"{meta['title']} > {title.strip()}\n{text}",
                "keywords": [k.strip() for k in one.get("keywords", "").split(",") if k.strip()], "type": meta["type"], "access": meta["access"],
                "status": status, "version": meta["version"], "sources": sources, "char_count": len(text),
                "content_hash": hashlib.sha256(text.encode()).hexdigest()[:16]})
    docs.append({**{k: meta[k] for k in ("id", "title", "type", "version", "updated", "access")}, "file": f"rag/documents/{f.name}", "sources": files, "chunk_count": n})

ids = [c["id"] for c in chunks]
if len(set(ids)) != len(ids): errors.append("청크 ID 중복")
if errors: sys.exit("검사 실패\n- " + "\n- ".join(errors))
data = {"schema_version": "1.0", "name": "랩나침반 지식베이스", "language": "ko", "source_snapshot": BASE, "access_levels": ACCESS,
    "rules": {"needs_confirmation": "추측하지 않고 확인되지 않았다고 답함", "access": "검색 전에 이용자 권한으로 거름. 일반 이용자는 public만", "citation": "답변에 doc_title과 section을 표시"},
    "counts": {"documents": len(docs), "chunks": len(chunks)}, "documents": docs, "chunks": chunks}
if "--check" not in sys.argv:
    (RAG / "knowledge.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"문서 {len(docs)}개, 청크 {len(chunks)}개, 최대 {max(c['char_count'] for c in chunks)}자, 확인 필요 {sum(c['status'] == 'needs_confirmation' for c in chunks)}개")
