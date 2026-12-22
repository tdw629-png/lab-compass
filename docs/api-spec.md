# API 명세 (Day 06, 2026-12-22)

공통 주소: `https://fhlxrvdcauwvvumgcokp.supabase.co`
공통 헤더: `apikey`, `Authorization: Bearer` 에 Supabase 공개용(publishable) 키. 로그인은 없습니다.

| 기능 | 메서드 · 경로 | 구분 |
|---|---|---|
| 논문 AI 읽기 (핵심) | POST `/functions/v1/ai-read` | 자체 API → Gemini |
| 연구실·논문·연도별 실적 조회 | POST `/rest/v1/rpc/lc_api` | DB API |

## 1. POST /functions/v1/ai-read

| 필드 | 필수 | 설명 |
|---|---|---|
| paperId | 예 | 논문 번호. 예: `12-111` |
| kind | 아니오 | `summary`(기본), `translation`, `prerequisites`, `glossary`, `ask` |
| question | kind가 ask일 때 | 질문. 500자까지 사용 |
| scope | 아니오 | `lab`이면 연구실 질문. 이때 `passages`가 꼭 필요하고 `paperId`에는 연구실 번호를 넣음 |
| passages | 아니오 (ask만) | 초록과 함께 읽을 자료 `[{ "text", "label" }]`. 40개, 합계 14,000자까지. 논문은 서지와 원문 발췌, 연구실은 소속·연구 주제·논문·특허·과제·모집 공고 제목 |
| history | 아니오 (ask만) | 앞선 질문·답변 2개까지 `[{ "q", "a" }]` |
| title, abstract | DB에 초록이 없을 때 | 화면이 공개 색인에서 가져온 제목·초록. 초록은 60~6,000자 |

요청
```json
{ "paperId": "12-111", "kind": "ask", "question": "핵심 결과와 한계는?", "title": "…", "abstract": "…" }
```
응답 200
```json
{ "ok": true, "kind": "ask", "saved": false, "found": true, "answer": "…", "general": null,
  "evidence": [{ "sentence": 3, "label": "초록 3번째 문장", "text": "…" }] }
```
`summary`는 `content: { what, how, found }`로 답합니다. 자료에 답이 없으면 `found: false`, `evidence: []`입니다. 거절하기 전에 AI가 자료를 한 번 더 확인합니다.
`general`은 용어 뜻이나 공부할 과목처럼 자료 밖의 일반 설명입니다. 화면에서 "자료 밖 일반 설명"으로 구분해 보여 줍니다.

| 코드 | 언제 | 안내 |
|---|---|---|
| 400 | 논문 번호·질문이 빔, kind 오류, JSON 문법 오류, 초록이 너무 김 | 질문을 입력해 주세요 등 |
| 401 | 인증 헤더 없음 | AI를 사용할 권한을 확인하지 못했어요 (화면 안내) |
| 404 | 논문이 없고 초록도 보내지 않음 | 저장된 논문이 없어요 |
| 422 | 초록 없음, 연구실에 보낸 자료 없음 | 이 논문은 초록이 없어 AI 읽기를 할 수 없어요 |
| 429 | IP당 1시간 100회, 전체 하루 300회 초과 (실행은 미검증) | 1시간 뒤 다시 시도해 주세요 |
| 502 | Gemini 오류 (서버에서 최대 4번 시도, 그중 세 번째는 예비 모델) | AI 답변을 지금 만들 수 없어요 |
| 503 | Gemini 키 미설정, 호출 제한 확인 실패 | 잠시 후 다시 시도해 주세요 |

- 저장: DB에 초록이 있는 논문의 요약·번역 등만 `ai_results`에 저장합니다. 화면이 보낸 초록의 결과와 질문·답변은 저장하지 않습니다.
- 연구실 질문은 교수 이름을 "이 교수"로 바꾸고 연락처는 보내지 않습니다. 사용자가 추가한 파일은 화면에서 확인을 받은 뒤에만 관련 부분을 보냅니다.
- 개인정보: 질문과 초록의 이메일·전화번호·주민등록번호 모양을 가린 뒤 Gemini에 보냅니다. 이름처럼 모양이 일정하지 않은 정보는 걸러지지 않습니다.
- 비밀키: `GEMINI_API_KEY`는 Supabase Secrets에만 있습니다.

## 2. POST /rest/v1/rpc/lc_api

요청 `{ "op": "yearly", "a": { "keys": ["7-12706"] } }` → 응답 `[{ "lab_key": "7-12706", "kind": "paper", "year": 2026, "n": 2 }]`

정해진 조회(op)만 받고, 없는 op는 400입니다. 공개 키로 표를 직접 읽거나 쓰면 401입니다.
