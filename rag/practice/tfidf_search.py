#!/usr/bin/env python3
"""TF-IDF 검색 실습. 파이썬 표준 라이브러리만 사용(설치·API 키·인터넷 필요 없음)

  python3 rag/practice/tfidf_search.py "순위는 어떻게 정해?"   질문 하나 검색
  python3 rag/practice/tfidf_search.py                        예시 질문 5개 시험

1) 글을 토큰으로 나눔  2) TF-IDF 벡터를 만듦  3) 코사인 유사도로 순서를 정함
"""
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

KNOWLEDGE = Path(__file__).resolve().parent.parent / "knowledge.json"
MIN_SCORE = 0.15  # 이보다 낮으면 '근거 없음'. 관련 질문의 1위는 0.17 이상, 무관한 질문은 0.13 이하였음(질문 12개로 잰 실습용 값)

# (질문, 3위 안에 나와야 할 청크). None은 지식베이스에 답이 없는 질문
QUESTIONS = [
    ("분야별 순위는 어떻게 정하고 믿어도 되나요?", "LC-FAQ-001#005"),
    ("논문이 안 나오는 연구실은 실적이 없는 건가요?", "LC-FAQ-001#004"),
    ("AI 요약이 안 되는 논문은 왜 그런가요?", "LC-FAQ-001#008"),
    ("저장한 연구실을 다른 기기로 옮기고 싶어요", "LC-GUIDE-001#007"),
    ("김치찌개 맛있게 끓이는 법", None),
]


def tokenize(text):
    """단어와, 한글 단어를 두 글자씩 자른 조각. '순위는'과 '순위를'이 '순위'로 만나게 됨"""
    tokens = []
    for word in re.findall(r"[가-힣]+|[a-z0-9]+", text.lower()):
        tokens.append(word)
        if "가" <= word[0] <= "힣" and len(word) > 2:
            tokens += [word[i:i + 2] for i in range(len(word) - 1)]
    return tokens


class TfidfIndex:
    def __init__(self, chunks):
        self.chunks = chunks
        counts = [Counter(tokenize(" ".join([c["section"], c["text"], *c["keywords"]]))) for c in chunks]
        df = Counter(t for count in counts for t in count)  # 토큰이 나온 청크 수
        self.idf = {t: math.log((1 + len(chunks)) / (1 + n)) + 1 for t, n in df.items()}  # 드문 말일수록 큼
        self.vectors = [self.vector(c) for c in counts]

    def vector(self, count):
        v = {t: (1 + math.log(n)) * self.idf[t] for t, n in count.items() if t in self.idf}
        size = math.sqrt(sum(x * x for x in v.values()))
        return {t: x / size for t, x in v.items()} if size else {}

    def search(self, question, top=3, min_score=MIN_SCORE):
        """[(점수, 청크)]를 점수순으로 돌려줌. 맞는 것이 없으면 빈 목록"""
        if not question.strip():
            raise ValueError("질문을 입력해 주세요")
        q = self.vector(Counter(tokenize(question)))
        scored = [(sum(x * v.get(t, 0) for t, x in q.items()), c) for v, c in zip(self.vectors, self.chunks)]
        return sorted((s for s in scored if s[0] >= min_score), key=lambda s: (-s[0], s[1]["id"]))[:top]


def load(access=("public",)):
    """권한이 맞는 청크만 읽음. 관리자 문서는 기본으로 빠짐"""
    data = json.loads(KNOWLEDGE.read_text(encoding="utf-8"))
    return [c for c in data["chunks"] if c["access"] in access]


def show(question, results):
    print(f"\n질문: {question}")
    if not results:
        print("  근거 없음: 문서에서 확인할 수 없어요")
    for rank, (score, c) in enumerate(results, 1):
        mark = " (확인 필요)" if c["status"] == "needs_confirmation" else ""
        files = ", ".join(dict.fromkeys(s["file"] for s in c["sources"])) or "없음"
        print(f"  {rank}. {c['id']}  점수 {score:.3f}  {c['doc_title']} > {c['section']}{mark}\n     출처 {files}")


def main():
    index = TfidfIndex(load())
    if len(sys.argv) > 1:
        try:
            question = " ".join(sys.argv[1:])
            show(question, index.search(question))
        except ValueError as e:
            sys.exit(str(e))
        return
    passed = 0
    for question, want in QUESTIONS:
        results = index.search(question)
        show(question, results)
        ok = want in [c["id"] for _, c in results] if want else not results
        passed += ok
        print(f"  → {'통과' if ok else '실패'} (기대: {want or '근거 없음'})")
    print(f"\n{passed}/{len(QUESTIONS)} 통과")
    sys.exit(passed != len(QUESTIONS))


if __name__ == "__main__":
    main()
