# 랩나침반 RAG 지식베이스

버전 1.0.0 · 2026-12-31 · 기준 소스 `4cdc610`

기존 서비스 코드와 화면은 바꾸지 않았습니다. 서버 함수와 임베딩은 2026-12-31에 배포했고, 공개 사이트 화면에는 아직 반영하지 않았습니다. 평가 결과는 [docs/rag-eval.md](../docs/rag-eval.md)에 있습니다. 검색 모듈은 [search/README.md](search/README.md)를 보세요.

## 문서 목록

| ID | 제목 | 버전 | 접근 권한 | 주요 출처 |
|---|---|---|---|---|
| LC-GUIDE-001 | 랩나침반 사용설명서 | 1.0.0 | public | web-gpt/reader.js, web-gpt/agent.js, docs/prd.md |
| LC-FAQ-001 | 자주 묻는 질문 | 1.0.0 | public | web-gpt/reader.js, ai-read, docs |
| LC-FEAT-001 | 주요 기능 설명서 | 1.0.0 | public | web-gpt, supabase/functions, docs |
| LC-ERR-001 | 이용자 오류 대응 안내서 | 1.0.0 | public | 화면 오류 문구가 있는 소스 |
| LC-OPS-001 | 운영자 오류 대응 안내서 | 1.0.0 | admin | docs/monitoring.md, docs/auto-collect.md, docs/api-spec.md |
| LC-GAP-001 | 확인 필요 목록 | 1.0.0 | public | 근거를 찾지 못한 항목 |

청크마다의 정확한 출처(파일과 근거 문구)는 `knowledge.json`의 `sources`에 있습니다.

## 청크 규칙

- `##` 제목 하나가 청크 하나. 700자를 넘으면 문단 단위로 나눔
- ID는 `문서ID#순번`. 예: `LC-FAQ-001#003`
- 임베딩에는 `embedding_text`(문서 제목 + 소제목 + 본문)를 사용
- `content_hash`가 바뀐 청크만 다시 임베딩
- `status`: `verified`(소스에서 확인) 또는 `needs_confirmation`(확인 필요)

## 사용할 때 지킬 점

1. **권한은 서버에서 검색 전에 거릅니다.** 일반 이용자에게는 `access: public`만 검색합니다. `access`는 표시일 뿐이라 파일 자체를 숨기지는 못합니다. 이 저장소는 공개 상태이므로, 관리자 문서를 숨겨야 한다면 비공개 위치로 옮기세요.
2. `needs_confirmation` 청크가 나오면 추측하지 않고 확인되지 않았다고 답합니다.
3. 개인정보, API 키, 교수·이용자 이름은 넣지 않습니다.

## 고치는 방법

1. `documents/`의 문서를 고치고 `version`과 `updated`를 바꿉니다.
2. `python3 rag/build_knowledge.py`를 실행합니다. 출처 문구가 소스에 없거나 개인정보·키 모양이 있으면 만들지 않습니다.
3. 소스가 바뀌었다면 `build_knowledge.py`의 `BASE`도 고칩니다.
