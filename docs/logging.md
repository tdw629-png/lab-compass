# 서비스 로그 수집 (2026-12-24)

브라우저 `sendLog()` → Edge Function `service-log` → DB 함수 `log_write()` → `service_logs`

## 1. 소스 분석: 어디에서 무엇을 기록하나

기존 함수의 본문은 바꾸지 않았습니다. `log.js`가 아래 함수의 실행 전후에 기록만 덧붙입니다. API 두 곳만 `lcmcp.js`에 직접 넣었습니다.

| 이벤트 | 레벨 | 발생 위치 | code / source |
|---|---|---|---|
| `app_ready` | info | reader.js `readRoute` 첫 실행 | 첫 화면까지 걸린 시간 |
| `page_view` | info | `readRoute` (화면이 바뀔 때만) | |
| `search_run` | info | `runSearch` | query, browse |
| `detail_open` | info | `openRow` | |
| `feature_run` | info | `askNow`, `Desk.ask`, `Desk.translate`, `orgGenerate`, `orgCopy`, `savePDF`, `Desk.download`, `Patents.open`, `OriginalFiles.open` | ai_question, evidence_search, notebook_ask, translate, mail_draft, mail_copy, pdf_save, patent_open, original_open |
| `ai_answer` | info | lcmcp.js `askServer` | summary, translation, prerequisites, glossary, ask |
| `record_save` | info | `toggleSave`, `toggleCompare`, 메모, AI 대화, 백업 | saved_add, saved_remove, compare_add, compare_remove, note, ai_talk, backup_export, backup_import |
| `record_save_failed` | error | 위와 같음 (저장한 값을 다시 읽어 확인) | 위와 같음 |
| `api_error` | warn(4xx), error | lcmcp.js `rpc`, `askServer`, reader.js `bytes` | timeout, network, bad_response, http_상태 / lc_api, ai-read, data_file |
| `app_error` | error | 전역 오류, 처리되지 않은 Promise, `failure`, AI 처리 중 코드 오류 | 오류 종류 / 파일:줄 |

`feature_run`은 버튼을 실행했다는 뜻이며 성공을 보장하지 않습니다.

## 2. 저장하지 않는 것

검색어, 질문, 메모, 메일, 파일 이름, 연구실·논문 번호, 오류 메시지, 주소의 검색 조건, IP 원문, 브라우저 정보, 사용자 식별값.
이 값들을 담을 열이 없고, 함수는 정해진 항목 외의 값이 있는 로그를 거부하며, DB도 형식을 다시 검사합니다.
IP는 비밀 값과 날짜를 섞은 해시로 바꿔 빈도 계산에만 쓰고 다음 날 정리합니다.

## 3. 익명 인증 검토: 쓰지 않음

- 익명 로그인은 방문자마다 `auth.users`에 사용자를 만들고 브라우저에 토큰을 남깁니다. 로그만을 위해서는 과합니다.
- 기본 한도가 IP당 1시간 30회라, 강의실처럼 IP를 함께 쓰면 31번째 사람부터 실패할 수 있습니다.
- 익명 사용자도 새로 만들 수 있어 남용을 막는 수단이 되지 못합니다. Supabase도 CAPTCHA를 함께 쓰도록 안내합니다.
- 회원 기능이나 기기 간 동기화가 생기면 다시 검토합니다.

대신 쓰는 대책: 허용 Origin, 공개 키 확인, 이벤트·값 허용 목록, 8KB·20건 제한, IP별 1분 300건·하루 2,000건, 전체 하루 5,000건, 30일 보관.
Origin과 공개 키는 흉내 낼 수 있으므로 가짜 로그를 완전히 막지는 못합니다. 전체 한도가 DB 용량을 지킵니다. 공격이 실제로 보이면 Cloudflare Turnstile을 추가합니다.

## 4. 배포 순서

1. **SQL**: Supabase > SQL Editor에서 `supabase/migrations/20261224120000_service_logs.sql` 전체를 실행합니다. 다시 실행해도 안전합니다.
2. **Edge Function**: 둘 중 하나로 배포합니다. 이름은 `service-log`입니다.
   - 대시보드: Edge Functions > 새 함수 > `supabase/functions/service-log/index.ts` 붙여 넣기 > 배포 > 함수 설정에서 JWT 확인(Verify JWT) 끄기
   - CLI: `supabase functions deploy service-log --project-ref fhlxrvdcauwvvumgcokp --no-verify-jwt`
   - 비밀 키를 따로 등록하지 않습니다. Supabase가 넣어 주는 환경변수를 읽습니다. JWT 확인을 끄는 이유는 publishable 키가 JWT가 아니기 때문이며, 함수가 키를 직접 확인합니다.
   - 다른 주소를 추가할 때만 Secrets에 `LOG_ALLOWED_ORIGINS`(쉼표로 구분)를 등록하고 `log.js`의 `HOSTS`에도 추가합니다.
3. **사이트**: `labcompass-kr.github.io` 저장소에 `log.js`, `lcmcp.js`, `index.html`, `deploy.sh`를 덮어쓰고 `./deploy.sh "로그 수집 추가"`를 실행합니다.
4. **소스 저장소**: `lab-compass`에 이 폴더의 파일을 같은 위치로 복사해 커밋합니다.

반드시 1 → 2 → 3 순서로 합니다. 순서가 바뀌어도 사이트는 동작하지만 그동안의 로그는 저장되지 않습니다.

## 5. 배포 후 확인

1. 사이트를 새로고침하고 검색, 연구실 저장, 상세 보기를 한 뒤 10초 기다립니다.
2. 개발자 도구 > Network에서 `service-log`가 200인지 봅니다. 401이면 공개 키, 403이면 Origin, 404면 함수 이름을 확인합니다.
3. SQL Editor에서 확인합니다.

```sql
-- 최근 로그
select occurred_at at time zone 'Asia/Seoul' as 시각, event_name, level, page, duration_ms, code, source
from service_logs order by id desc limit 50;

-- 최근 7일 오류
select event_name, code, source, count(*) from service_logs
where level <> 'info' and occurred_at > now() - interval '7 days' group by 1,2,3 order by 4 desc;

-- 처리 시간 (중앙값, 95%)
select event_name, code, count(*), percentile_cont(0.5) within group (order by duration_ms) as p50,
       percentile_cont(0.95) within group (order by duration_ms) as p95
from service_logs where duration_ms is not null group by 1,2 order by 3 desc;

-- 권한: 네 값이 모두 false, RLS는 true여야 정상
select has_table_privilege('anon','public.service_logs','select')  as 조회,
       has_table_privilege('anon','public.service_logs','insert')  as 추가,
       has_table_privilege('anon','public.service_logs','update')  as 수정,
       has_table_privilege('anon','public.service_logs','delete')  as 삭제,
       (select relrowsecurity from pg_class where oid='public.service_logs'::regclass) as rls;
```

4. 공개 키로 직접 조회해 401 또는 403이 나오는지 봅니다. `<공개키>`는 `supabase-config.js`의 값입니다.

```bash
curl -i "https://fhlxrvdcauwvvumgcokp.supabase.co/rest/v1/service_logs?select=*" -H "apikey: <공개키>"
```

5. 브라우저 콘솔에서 `sendLog('login')`을 실행합니다. 허용 목록에 없으므로 저장되지 않아야 합니다.
6. 개발자 도구에서 `service-log` 요청을 차단하고 검색·저장이 그대로 되는지 봅니다.

## 6. 되돌리기

`index.html`에서 `log.js`를 부르는 `<script>` 한 개를 지우고 배포하면 수집이 바로 멈춥니다. 표와 함수는 남겨도 됩니다.

## 7. 이벤트 추가

`service-log/index.ts`의 `EVENTS`에 이름, 레벨, code를 추가해 배포한 다음 화면 코드에서 부릅니다.
`sendLog('이벤트명', { level: 'info', duration: 123, code: '정해진_코드' })`

## 8. 시험 기록 분리 (2026-12-24)

`log.js`는 자동 시험 브라우저(`navigator.webdriver`)에서 로그를 보내지 않습니다. 13:10의 `api_error http_500` 2건(ID 15, 19)처럼 로컬 시험 기록이 운영 로그에 섞이는 것을 막기 위해서입니다. 사람이 직접 사이트를 열어 하는 시험은 지금처럼 기록됩니다.
