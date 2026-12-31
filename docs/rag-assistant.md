# AI 도우미 (RAG, 2026-12-31)

화면 오른쪽 아래 "AI 도우미". 사용법·기능·오류를 지식베이스(`rag/`)에서 찾아 답합니다. 연구실을 찾아 주는 기능이 아니며, 그런 질문은 연구실 탐색 Agent로 안내합니다.

질문 → `rag-assistant` → 개인정보 가리기 → 임베딩 → `rag_match`(권한으로 거른 상위 3개 문서) → Gemini → 답 검사 → 답과 실제 사용한 문서

## 근거 확인

- 기준 점수를 넘는 문서가 없으면 LLM을 부르지 않고 "제공된 문서에서는 확인할 수 없어요."
- LLM이 실제로 쓴 문서 번호를 적고, 서버가 확인한 문서만 제목·출처를 표시
- 쓴 문서에 없는 숫자나 주소가 답에 있으면 한 번 다시 만들고, 또 틀리면 답하지 않음. 숫자가 아닌 문장의 정확성까지 보장하지는 못함
- '확인 필요' 문서를 쓰면 화면에 표시

## 권한과 보호

| 항목 | 방법 |
|---|---|
| 관리자 문서 | 서버가 로그인 토큰과 `collect_admins`를 확인했을 때만 검색. 브라우저가 보낸 권한 값은 보지 않음. 공개 화면의 도우미는 항상 일반 문서만 봄 |
| API 키 | Supabase Secrets의 `GEMINI_API_KEY`. 브라우저, 응답, 로그에 없음 |
| 개인정보 | 이메일·전화번호·주민등록번호 모양을 가린 뒤 전송. 이름은 가려지지 않아 화면에서 적지 말라고 안내 |
| 저장 | 질문과 답을 서버·로그·브라우저 저장소에 남기지 않음. 한도 계산용 IP 해시만 2일 보관 |
| 한도 | 전체 1분 8회, 하루 500회, IP당 1시간 100회. 잘못된 질문은 세지 않음 |
| 주소 | 다른 사이트의 브라우저 요청은 403 |

## API

`POST /functions/v1/rag-assistant`, 본문 `{"question":"비교는 몇 곳까지 돼?"}`

| 상황 | HTTP | 응답 |
|---|---|---|
| 정상 | 200 | `status: "ok"`, `answer`, `sources[]`(청크 ID, 문서 제목, 원문, 출처 파일, 점수), `request_id` |
| 근거 없음 | 200 | `status: "no_context"`, "제공된 문서에서는 확인할 수 없어요.", `sources: []` |
| 잘못된 입력 | 400, 413 | `status: "invalid_input"`, `message` |
| 권한 없음 | 401, 403 | `status: "unauthorized"` |
| 한도 초과 | 429 | `status: "rate_limited"` |
| AI·DB 오류 | 502, 503 | `status: "upstream_error"` |

## 배포 상태와 남은 순서

1. 완료(2026-12-31): DB 마이그레이션 2개, 청크 65개 임베딩, `rag-search`와 `rag-assistant` 배포
2. 남음: `web-gpt/index.html`, `web-gpt/assistant.js`를 `labcompass-kr.github.io` 저장소에 복사하고, `deploy.sh`의 파일 목록에서 `'agent.js'` 뒤에 `'assistant.js'`를 더한 다음 `./deploy.sh "AI 도우미 추가"`

서버 함수를 다시 배포할 때는 `supabase functions deploy rag-search`와 `supabase functions deploy rag-assistant`를 실행합니다. JWT 확인은 켜 둡니다.

## 끄기와 되돌리기

- 서버: Secrets에 `RAG_ASSISTANT=off`
- 화면: `supabase-config.js`에 `assistant: false`, 또는 index.html의 `assistant.js` 줄 삭제

## 시험

```bash
node --test --experimental-strip-types supabase/functions/rag-assistant/lib.test.ts
```

실제 서버로 한 평가는 [rag-eval.md](rag-eval.md)에 있습니다.
