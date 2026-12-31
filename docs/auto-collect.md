# 논문 인용 수·철회 공지 자동 수집 (2026-12-29)

Supabase Cron(매시 12분, 42분) → Edge Function `collect-crossref` → Crossref API → `crossref_metrics` → 사이트 `citations.js`

## 1. API를 고른 이유

| 후보 | 판단 |
|---|---|
| **Crossref (선택)** | 무료, 키 없음, 100편씩 묶어 조회. 인용 수와 철회·정정 공지를 함께 제공. 이미 `papercheck.js`에서 사용 중 |
| OpenAlex | 전에 인용 수를 모으다 조회 한도에 걸려 836편 중 236편만 저장됨 |
| Semantic Scholar | 키 없이는 여러 이용자가 한도를 나눠 써서 정기 수집에 맞지 않음 |
| KIPRIS, NTIS | 이용 승인과 인증키가 필요해 이번 범위에서 제외 |

## 2. 표와 함수

| 이름 | 내용 | 읽을 수 있는 사람 |
|---|---|---|
| `crossref_metrics` | DOI별 인용 수, 등록 제목, 공지 (고유 키 `doi`) | 서버. 방문자는 `lc_crossref`, `lc_crossref_lab`로만 |
| `crossref_history` | 값이 달라진 달의 인용 수 (고유 키 `doi, month`) | 위와 같음 |
| `collect_logs` | 시작·종료, 요청·찾음·변경·제외·실패 건수, 오류 | 관리자 |
| `collect_admins` | 관리자 목록 | 본인 행만 |

## 3. 수집 규칙

- 30분마다 1,000편. 연구실과 연결된 논문을 먼저, 그다음은 가장 오래전에 확인한 순서. 약 27,800편을 14시간쯤에 한 바퀴 돎
- 한 번 실행은 100초쯤에서 멈추고, 다 받지 못한 논문은 다음 실행에서 가장 먼저 이어받음
- 새 논문을 DB에 넣으면 다음 실행 때 대상에 자동으로 들어감
- 실패하면 1초, 3초, 9초(또는 Crossref가 알려 준 시간) 뒤 최대 3회 재시도. 한 번 실행에 최대 40회 호출
- 잘못된 DOI 때문에 묶음 전체가 거절되면 반씩 나눠 그 DOI만 골라냄
- 인용 수가 없거나 음수·소수이면 저장하지 않고 로그에 남김. 조회되지 않은 논문의 이전 값은 지우지 않음
- Crossref에 없는 DOI는 오류가 아니라 `not_found`로 기록

## 4. 비밀값과 권한

| 값 | 위치 |
|---|---|
| Cron 호출용 비밀값 `collect_cron_secret` | Vault (마이그레이션이 만듦) |
| `CROSSREF_MAILTO` (선택) | Edge Functions > Secrets. Crossref가 권하는 연락 메일 |

Crossref는 인증키가 없습니다. 함수는 Cron 비밀값 또는 관리자 로그인이 없으면 401로 거절합니다.

## 5. 배포 순서

1. **DB**: `supabase/migrations`의 `crossref_auto_collect`, `crossref_cron` 실행 (2026-12-29 적용됨)
2. **함수**: `supabase functions deploy collect-crossref --project-ref fhlxrvdcauwvvumgcokp --no-verify-jwt` (적용됨)
3. **사이트**: `web-gpt`의 `index.html`, `citations.js`, `admin.html`, `admin.js`를 `labcompass-kr.github.io` 저장소에 복사하고 `deploy.sh`의 파일 목록에 `citations.js`를 더한 뒤 실행
4. **관리자**: Supabase > Authentication > Users > Add user로 계정을 만들고 SQL Editor에서 실행

```sql
insert into public.collect_admins (user_id) select id from auth.users where email = '본인 이메일';
```

5. 공개 가입은 쓰지 않으므로 Authentication > Sign In / Providers에서 새 가입 허용을 끄는 것을 권장

## 6. 테스트

```bash
node --test --experimental-strip-types supabase/functions/collect-crossref/lib.test.ts
```

배포 후 확인:
1. 비밀값 없이 함수를 부르면 401
2. `/admin.html`에서 로그인 → 최근 수집 시각, 건수, 성공률이 보임
3. DOI 하나를 다시 받기 → 성공, 두 번째는 변경 0건
4. 30분 뒤 수집 기록에 "정기 수집"이 추가됨
5. 연구실 `7-20323` 상세에 "논문 인용 현황"이 보임. 다른 칸은 전과 같음

## 7. 멈추거나 되돌리기

```sql
select cron.unschedule('crossref-hourly');  -- 자동 수집만 멈춤
```

사이트에서는 index.html의 `citations.js` 줄을 지우면 됩니다. 기존 표와 함수는 바꾸지 않았습니다.

## 공개 원문 확인 (collect-oa)

Supabase Cron `open-access-scan`(5분마다) → Edge Function `collect-oa` → Semantic Scholar 일괄 조회(500편씩, 키 없음) → `research_oa_index.flags`, `original_candidates` → 사이트 `openaccess.js`

- 확인할 논문이 남아 있을 때만 실행. 한 번에 약 2,500건, 전체 약 72만 건
- 처음 보는 주소는 PDF가 실제로 받아지는지 몇 편씩 확인하고, 결과를 `oa_hosts`에 모아 믿을 주소만 사이트에서 엶
- 사이트 안에서 여는 것은 CC 라이선스, 공공 영역, 전면 공개 학술지만. 출판사가 자동 수신을 막으면 우회하지 않고 출판사 페이지로 연결
- 원문 파일은 저장하지 않음. 이용자가 열면 `original-open`이 아는 주소에서 받는 즉시 브라우저로 전달(저장 안 함). 막혀 있으면 PMC 사본을 찾고, 그래도 안 되면 `original-fetch`가 넓게 찾아 잠시 보관
- `original-open` 한도: 한 사람당 1시간 120회, 전체 하루 3,000회. 넘으면 기존 방식으로 넘어감
- 공용 한도가 붐비면(HTTP 429) `partial`로 기록하고 다음 실행에서 이어감
- Semantic Scholar가 일부 논문을 응답에서 빼는 경우가 있어, 개수가 다르면 DOI로 짝을 맞춤. 빠진 논문은 `4`로 두고 나중에 다시 확인. 응답이 10% 넘게 모자라면 실패로 기록
- DB가 440MB를 넘으면 멈춤(무료 플랜 한도 500MB)

| 표시 | 뜻 | 화면 |
|---|---|---|
| `-` | 아직 확인하지 않음 | 없음 |
| `0` | 공개 원문 없음 | 없음 |
| `1` | 사이트에서 열 수 있음 | 원문 바로 보기 |
| `2` | 출판사 페이지에서 무료 | 출판사 무료 원문 |
| `3` | 출판사에서 무료, 사이트에서 열리는지 다시 확인할 것 | 출판사 무료 원문 |
| `4` | 저장소 사본이 있고 열리는지 다시 확인할 것 | 없음 |

멈추기: `select cron.unschedule('open-access-scan');`
단위 테스트: `deno test supabase/functions/collect-oa/lib.test.ts`

## 새 논문 추가 (collect-new)

Supabase Cron `new-papers-daily`(매일 15:00 UTC, 한국 시간 자정) → Edge Function `collect-new` → PubMed(E-utilities, 키 없음) → `research_chunks` 95번 표(새논문) → 사이트 `lc_new_papers`

- 저자 소속에 Korea가 있는 새 등록 논문을 받아 `schools.ts`의 영문 표현으로 대학을 찾음. 국내 대학이 확인되지 않으면 넣지 않음. 대학 표현을 더하려면 `schools.ts`만 고치면 됨
- 마지막으로 끝낸 날의 이틀 전부터 다시 살피므로 하루 실패해도 다음 날 이어짐
- DOI나 PMID가 기존 표에 있으면 넣지 않음. 정오표·철회 공지도 제외
- 교수와는 연결하지 않음(이름이 같은 사람이 많음). 대학까지만 표시
- 넣은 논문은 collect-oa, collect-pmc가 먼저 확인. 최근 3,000편은 PMC에 늦게 올라오는 경우가 있어 매일 다시 봄
- DB가 470MB를 넘거나 95번 표가 95,000편을 넘으면 멈춤(`skipped`)
- 95번 표는 행 순서가 논문 번호라 행을 지우거나 끼워 넣으면 안 됨
- 시험: `node --test --experimental-strip-types supabase/functions/collect-new/lib.test.ts`
- 멈추기: `select cron.unschedule('new-papers-daily');`
