# 지식베이스 검색 모듈

질문과 관련된 문서를 상위 3개까지 문서 ID, 출처, 유사도 점수와 함께 돌려줍니다. 기존 화면과 서버 함수는 바꾸지 않았습니다. 2026-12-31에 서버 함수를 배포하고 청크 65개를 임베딩했습니다.

| 파일 | 역할 |
|---|---|
| `supabase/functions/rag-search/lib.ts` | 청크 분할, 임베딩, 로컬 검색, 예외. 모델과 차원을 정하는 유일한 곳 |
| `supabase/functions/rag-search/index.ts` | 서버 함수 |
| `supabase/migrations/*_rag_search.sql` | pgvector 표와 검색 함수 |
| `rag/search/cli.ts` | 임베딩·검색 명령줄 도구 |
| `lib.test.ts`, `rag/search/db.test.sql` | 시험 |

모델 `gemini-embedding-2`, 768차원. 문서와 질문 모두 같은 값을 씁니다.

## 환경변수 (서버나 터미널에만 둠. 파일·브라우저·GitHub에 넣지 않음)

| 이름 | 용도 |
|---|---|
| `GEMINI_API_KEY` | 임베딩. 서버 함수는 Supabase Secrets에 이미 있는 값을 사용 |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | 명령줄에서 pgvector를 쓸 때. 둘 중 하나라도 없으면 로컬 검색 |

## 실행 (Node.js 22.6 이상, 설치할 패키지 없음)

```bash
node --experimental-strip-types rag/search/cli.ts index               # 바뀐 청크만 임베딩
node --experimental-strip-types rag/search/cli.ts search "비교는 몇 곳까지 돼?"
node --experimental-strip-types rag/search/cli.ts eval                # 실제 점수 측정
```

`--local`은 로컬 검색을 강제하고, `--admin`은 관리자 문서까지, `--json`은 전체 값을 보여 줍니다. 로컬 벡터는 `rag/search/index.local.json`에 저장되며 Git에 올라가지 않습니다.

## 서버 함수로 쓰기

1. 마이그레이션 적용 (2026-12-31 적용됨)
2. `cli.ts sql`로 만든 `rag/search/load.sql`을 Supabase SQL Editor에서 실행
3. `supabase functions deploy rag-search`
4. SQL Editor에서 임베딩 실행. `<공개키>`는 사이트의 publishable 키

```sql
select net.http_post(
  url := (select decrypted_secret from vault.decrypted_secrets where name = 'collect_project_url') || '/functions/v1/rag-search',
  headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer <공개키>', 'apikey', '<공개키>',
    'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'collect_cron_secret')),
  body := '{"action":"embed"}'::jsonb, timeout_milliseconds := 60000);
select count(*) as 전체, count(embedding) as 임베딩됨 from public.rag_chunks;
```

요청 `{"question":"비교는 몇 곳까지 돼?"}` → 응답
`{"ok":true,"model":"…","dim":768,"results":[{"rank":1,"doc_id":"LC-FAQ-001","section":"…","score":0.0,"sources":["web-gpt/reader.js"],"text":"…"}]}` (점수는 형식 예시)

## 예외

| 코드 | HTTP | 언제 |
|---|---|---|
| `empty_question`, `question_too_long` | 400 | 빈 질문, 300자 초과 |
| `unauthorized` | 401 | 비밀값 없이 관리자 문서나 임베딩을 요청 |
| `no_results` | 404 | 기준 점수를 넘는 문서가 없음 |
| `rate_limited` | 429 | 1분 30회, 하루 500회, IP당 1시간 100회 초과 |
| `embedding_failed` | 502 | 임베딩 서버 오류(3번 시도 뒤) |
| `index_empty`, `not_configured` | 503 | 임베딩 전, 키 없음 |

실패 응답도 `results: []`를 포함합니다.

## 시험

```bash
node --test --experimental-strip-types supabase/functions/rag-search/lib.test.ts          # 네트워크·키 없이
psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f rag/search/db.test.sql                          # 시험용 DB. 끝나면 되돌림
```

## 기준 점수

`MIN_SCORE`는 0.65입니다. 2026-12-31에 조정용 질문 12개로 쟀을 때 관련 질문의 1위 점수는 0.706 이상, 무관한 질문은 0.591 이하였습니다. 문서나 모델이 바뀌면 `eval`로 다시 재고 두 서버 함수를 다시 배포하세요.
