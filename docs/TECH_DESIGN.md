# 랩나침반 기술 설계서 (TECH_DESIGN)

- 팀: 소윤주 · 작성일: 2026-12-18 (Day 04) · 고친 날: 2026-12-22 (Day 06)
- 근거: [PRD](prd.md), GPT로 만든 사이트 v14(개발자 인수인계 문서), Supabase 프로젝트 `lab-compass`
- 범위: 공개 사이트 (GPT로 만든 화면 + Supabase DB·AI 연동). 이전 v15(ChatGPT Sites) 설명 중 지금과 다른 부분은 고쳤습니다.

## 1. 한눈에 보기

| 항목 | 내용 |
|---|---|
| 서비스 | 연구실 진학 준비생이 교수별 논문·특허·과제를 한곳에서 같은 기준으로 비교하고, AI로 논문을 쉽게 읽도록 돕는 사이트 |
| 프론트엔드 | 정적 HTML·JavaScript. 소스는 `web-gpt/`(화면 `reader.js`, DB·AI 연결 `lcmcp.js`), GitHub Pages로 배포 (https://labcompass-kr.github.io) |
| DB | Supabase PostgreSQL (서울 `ap-northeast-2`), 프로젝트 URL `https://fhlxrvdcauwvvumgcokp.supabase.co` |
| 서버 함수 | Supabase Edge Functions: `ai-read`(논문 AI), `original-fetch`(공개 원문). `s2-proxy`, `crossref-proxy`는 만들어 두었지만 공개 사이트에서는 쓰지 않음 |
| AI | Google Gemini (`gemini-3.5-flash-lite`, 예비 `gemini-3.5-flash`(`GEMINI_BACKUP_MODEL`), Edge Function에서만 호출) |
| 인증 | 없음 (로그인 없이 운영하기로 결정). 저장한 연구실·메모·AI 대화는 브라우저 localStorage |
| 데이터 | 교수·연구실 33,426곳(중복을 숨기고 31,681곳 표시, 2026-12-23), 논문 37,096건, 특허 15,349건, 과제·보고서 7,614건, 모집공고 295건, 학교 456곳, 교수↔자료 연결 45,712건 (나머지는 2026-12-22 기준) |

## 2. 시스템 구조

```mermaid
flowchart LR
  subgraph B["브라우저 (이용자)"]
    UI["랩나침반 공개 사이트<br/>index.html · reader.js · lcmcp.js"]
    LS[("localStorage<br/>비교함·내 연구실함·메모")]
  end
  subgraph H["GitHub Pages"]
    W["labcompass-kr.github.io<br/>정적 파일 + 내장 자료 data/*.b64.txt"]
  end
  subgraph S["Supabase (서울)"]
    RPC["DB API lc_api<br/>정해진 조회만"]
    DB[("PostgreSQL + RLS<br/>표 직접 접근 차단")]
    EF["Edge Function ai-read<br/>입력 확인·개인정보 가리기·호출 제한"]
  end
  subgraph X["외부 서비스"]
    PUB["Europe PMC · Crossref · OpenAlex<br/>공개 초록·피인용"]
    GM["Google Gemini"]
  end
  W --> UI
  UI <--> LS
  UI -- "publishable 키" --> RPC --> DB
  UI -- "제목·초록·질문" --> EF
  UI -- "초록 조회" --> PUB
  EF -- "service_role" --> DB
  EF -- "GEMINI_API_KEY (Secrets)" --> GM
```

원본: [architecture.mmd](architecture.mmd)

### 데이터 흐름

1. **첫 화면**: 브라우저가 GitHub Pages에서 화면을 받은 뒤 `reader.js`의 `fetchTable(t)`가 DB 함수 `lc_api`(op `rows`)를 2,500행씩 나눠 호출해 표 11개(2, 3, 6, 7, 11, 12, 13, 15, 16, 17, 18)의 원본 행 배열을 받습니다. 사이트의 기존 화면 코드는 바뀌지 않습니다.
2. **속도**: 내장 압축 자료 해제와 DB 요청을 동시에 시작합니다. 받은 DB 응답은 브라우저 Cache Storage(`lc-db-v1`)에 저장해 재방문 때 바로 쓰고 뒤에서 새로 받아 갱신합니다.
3. **대체 경로**: 10초 안에 응답이 없거나 오류이면 내장 압축 자료(`data/*.b64.txt`)를 쓰고 "지금은 DB에 연결할 수 없어 내장 자료로 보여 드려요" 안내를 띄웁니다.
4. **AI**: 브라우저가 공개 색인(Europe PMC·Crossref·OpenAlex)에서 초록을 가져옴 → 제목·초록·질문을 `ai-read`로 보냄 → 서버가 입력 확인, 개인정보 가리기, 호출 제한을 거쳐 Gemini 호출 → 근거 문장과 함께 화면에 표시.
5. **개인 설정**: 비교함(`lc2_compare`), 내 연구실함(`lc2_saved`), 메모(`lc2_notes`)는 localStorage에만 저장하고 서버로 보내지 않습니다.

### DB로 옮기지 않은 것

- 대학별 검색용 대형 논문 표(표 22~79, 약 80만 건)는 교수와 연결된 48건만 DB로 옮기고 나머지는 사이트 안 검색 색인으로 유지합니다.
- 모집요강·통계·추천 색인 등 보조 표(표 0, 1, 4, 5, 8~10, 14, 19~21, 80~91)도 사이트 안에 둡니다.

## 3. 데이터 사전

| 테이블 | 주요 필드 | 자료형 | 키 | 설명 |
|---|---|---|---|---|
| labs | key | text | PK | 사이트 키 그대로. 예: `7-12706` (표 7의 12706번 행) |
| labs | university, name, department, lab_name, research_topic | text | | 대학, 교수, 학과, 연구실, 연구 주제 |
| labs | email, phone, profile_url, note | text | | 기관이 공개한 이메일·업무 전화·소개 링크·참고 사항 |
| labs | site_counts, site_metrics, duplicate_of | jsonb, text | | 사이트 표의 실적 칸, 사이트 사전 집계(2022~2026), 중복 연구실 대표 키 |
| lab_items | lab_key + item_key | text | PK, lab_key FK | 교수↔자료 연결. kind: paper·patent·project·notice·other |
| papers | paper_id | text | PK | 사이트 논문 키(`12-36471`) 또는 Semantic Scholar paperId |
| papers | title, year, venue, doi, url, author_name, university | text, int | | 기간별 실적은 year로 계산 |
| patents | row_key, title, year, inventor, applicant, number_info, status | text, int | row_key UK | 사이트 특허 키(`15-1915`), 발명의 명칭, 출원인, 출원·등록 |
| projects | row_key, title, kind, year, end_year, agency, period_text | text, int | row_key UK | 과제·보고서 키(`17-5936`). end_year는 기간 문자열에서 추출 |
| notices | key, kind, university, professor, title, deadline, url | text | PK | 모집공고. kind: deadline(기한)·rolling(상시) |
| schools | key, name, region, phone, homepage, address | text | PK | 학교명단 |
| ai_results | paper_id + kind + lang + model + prompt_version, content | text, jsonb | PK, paper_id FK | AI 요약·번역·사전 지식·용어 설명 캐시 |
| ai_usage | id, ip, kind, at | bigint, text, timestamptz | PK | AI 호출 제한용 접속 IP 기록. 2일 지난 기록은 다음 AI 호출 때 삭제 |
| professors | author_id, name, paper_count, fetched_at | text, int, timestamptz | PK | Semantic Scholar 검색 캐시(7일) |
| 공통 | raw | jsonb | | 원본 행 전체. `site_rows`가 이 값을 사이트에 그대로 돌려줌 |
| 공통 | source, table_no | text, smallint | | 출처(labcompass·semantic_scholar·crossref·sample)와 사이트 원래 표 번호 |

### 함수·뷰

| 이름 | 입력 | 출력 | 용도 |
|---|---|---|---|
| `lc_api(op, a)` | 정해진 조회 이름과 값 | jsonb | 공개 사이트가 DB를 읽는 유일한 통로 |
| `ai_allow(p_ip, p_kind)` | IP, 종류 | ok·ip·daily | AI 호출 제한 (IP당 1시간 100회, 하루 전체 300회). 서버만 호출 |
| `site_rows(p_table, p_base)` | 표 번호, 사이트 기준 행 수 | 원본 행 jsonb 배열 | 사이트 `fetchTable` 대체. 행 수가 다르면 오류를 내 사이트가 내장 자료로 대체 |
| `lab_stats(p_lab_keys, p_from_year, p_to_year)` | 교수 키 배열, 기간 | 논문 수·특허 수·과제 수·가장 늦은 과제 종료 연도 | 기간별 실적 비교 (숫자는 AI가 아닌 DB가 계산) |
| `lab_yearly` | | 교수·종류·연도별 건수 | 비교·컨택 화면의 연도별 실적 꺾은선 차트 (논문·특허·과제, 최근 5년·10년·전체) |
| `professor_stats`, `professor_papers_by_year` | | | Semantic Scholar 캐시용 (예시 데이터 비교) |

## 4. ERD

```mermaid
erDiagram
  labs ||--o{ lab_items : "lab_key"
  lab_items }o--|| papers : "paper_id"
  lab_items }o--|| patents : "patent_key"
  lab_items }o--|| projects : "project_key"
  lab_items }o--|| notices : "notice_key"
  schools ||--o{ labs : "school_key"
  schools ||--o{ notices : "school_key"
  labs |o--o{ labs : "duplicate_of"
  papers ||--o{ ai_results : "paper_id"
  professors ||--o{ professor_papers : "author_id"
  papers ||--o{ professor_papers : "paper_id"
  labs {
    text key PK "7-12706"
    smallint source_table
    text university
    text name
    text department
    text lab_name
    text research_topic
    text email
    jsonb site_metrics
    text duplicate_of FK
    text school_key FK
    jsonb raw
  }
  lab_items {
    text lab_key PK,FK
    text item_key PK
    smallint item_table
    text kind "paper·patent·project·notice·other"
  }
  papers {
    text paper_id PK "12-36471 또는 S2 paperId"
    text title
    int year
    text venue
    text doi
    text author_name
    text source "labcompass·semantic_scholar·…"
    jsonb raw
  }
  patents {
    bigint id PK
    text row_key UK "15-1915"
    text title
    int year
    text inventor
    text applicant
    text status
    jsonb raw
  }
  projects {
    bigint id PK
    text row_key UK "17-5936"
    text title
    text kind
    int year
    int end_year
    text agency
    jsonb raw
  }
  notices {
    text key PK "2-5"
    text kind "deadline·rolling"
    text university
    text title
    text deadline
    jsonb raw
  }
  schools {
    text key PK "6-5"
    text name
    text region
    jsonb raw
  }
  ai_results {
    text paper_id PK,FK
    text kind PK "summary·translation·prerequisites·glossary"
    text lang PK
    jsonb content
    text model PK
    text prompt_version PK "v4"
  }
  ai_usage {
    bigint id PK
    text ip "호출 제한용, 2일 지난 기록은 다음 호출 때 삭제"
    text kind
    timestamptz at
  }
  professors {
    text author_id PK "Semantic Scholar"
    text name
    int paper_count
    timestamptz fetched_at
  }
  professor_papers {
    text author_id PK,FK
    text paper_id PK,FK
  }
```

원본: [erd.mmd](erd.mmd)

- labs 1:N lab_items, lab_items N:1 papers·patents·projects·notices → 교수와 자료는 N:M
- papers 1:N ai_results
- lab_items.lab_key는 `on delete cascade`

### CRUD

| 작업 | 누가 | 내용 |
|---|---|---|
| Create | 관리자·Edge Function | 사이트 원자료는 일회용 적재 함수로 등록(완료 후 잠금). Semantic Scholar 결과와 AI 결과는 Edge Function이 등록 |
| Read | 브라우저(anon) | `lc_api`로만 읽음 |
| Update | 관리자·Edge Function | 원자료 변경 시 같은 키로 upsert. Semantic Scholar 캐시는 7일 후 갱신 |
| Delete | 관리자 | 연구실 삭제 시 연결 cascade. 이용자 삭제 기능 없음 |

SQL: [`supabase/migrations/20261218000000_init_labcompass.sql`](../supabase/migrations/20261218000000_init_labcompass.sql), [`supabase/migrations/20261218030000_labcompass_site_data.sql`](../supabase/migrations/20261218030000_labcompass_site_data.sql)

## 5. 보안 (RLS·키)

| 항목 | 설정 |
|---|---|
| RLS | 모든 공개 테이블 활성화 |
| SELECT | 공개 키의 표 직접 권한을 회수함(2026-12-21). `public read` 정책은 남아 있지만 권한이 없어 직접 조회는 401 |
| INSERT·UPDATE·DELETE | 정책 없음 → 브라우저에서 거부. 쓰기는 service_role(Edge Function)만 |
| 브라우저 키 | `supabase-config.js`의 URL과 publishable 키(공개용). `lc_api`와 `ai-read`만 사용 |
| 서버 비밀 값 | `SUPABASE_SERVICE_ROLE_KEY`(자동 제공), `GEMINI_API_KEY`(Supabase Secrets). 코드·GitHub에 값 없음 |
| 개인정보 | 회원 정보 없음. AI 호출 제한용 접속 IP만 `ai_usage`에 잠시 보관. 교수 이메일·전화는 기관 공개 정보 |
| AI로 보내는 정보 | 논문 제목·초록·질문만. 이메일·전화번호·주민등록번호 모양은 브라우저와 서버에서 가림. 이름은 거르지 못함 |
| 보안 점검 | 2026-12-22 보안 점검 경고 3건: 공개 실행 가능한 함수 `lc_api`(의도한 통로, 2건)와 `lab_import_bulk`(적재용. 토큰이 있어야 하고 토큰은 모두 만료) |
| 적재 함수 | `bulk-load`는 SHA-256 토큰 확인 후 적재, 완료 후 토큰 만료·410 응답으로 잠금 |

## 6. API 연동

| 함수 | 요청 | 응답 | 오류 대응 |
|---|---|---|---|
| `s2-proxy` | `action=search&q=…` / `action=papers&authorId=…` | 저자 후보, 저자별 논문 (DB 저장) | 10초 제한, 429면 1회 재시도, 실패 시 DB 캐시·예시 데이터 |
| `crossref-proxy` | `action=search&q=…&from=&until=` / `action=abstract&paperId=…` | 논문 검색 결과, 초록 보충 | 10초 제한, 논문 유형만 검색, HTML 기호 제거 |
| `ai-read` | `paperId`, `kind`(summary·translation·prerequisites·glossary·ask), `question`, `title`, `abstract` | 요약·번역·사전 지식·용어, 질문 답변과 근거 문장 번호 | 자세한 내용은 [api-spec.md](api-spec.md). 형식 오류·과부하 때 최대 3번 시도, 자료에 없으면 "이 자료에서는 확인할 수 없어요" |

## 7. 데이터 이전 절차

1. `node scripts/dump.mjs <사이트 경로> site.json` — 사이트 압축 자료(Zstandard) 해독
2. `python3 scripts/transform.py site.json csv` — 테이블별 CSV 7개 생성
3. `python3 scripts/load.py` — 일회용 적재 함수로 업로드
4. SQL로 행 수 검증, `site_rows` 결과와 원자료 비교

## 8. 실행과 증거

- 실행 방법: [RUN.md](RUN.md) (설치·빌드·검사·실행 확인 완료)
- DB 구축 증거: [images/db-evidence.png](images/db-evidence.png)
- 테스트 기록: [TEST_LOG.md](TEST_LOG.md)

## 9. 알려진 한계와 다음 작업

- 첫 방문 첫 데이터 표시 3.0~4.8초(해외 작업 공간에서 서울 DB까지 측정, DB 처리 자체는 0.4초 이내). 재방문은 브라우저 저장본으로 약 1.0초. 국내 접속 첫 방문 측정 필요
- 사이트 링크 정보(교수↔자료)는 화면에서는 아직 내장 자료(`0.bin`)를 사용하고, DB의 `lab_items`는 기간별 실적 계산에 사용
- 연결된 논문·특허·과제가 없는 연구실이 많음 (약 2만 2천 곳). 사이트에 빈 실적으로 표시됨
- AI가 드물게 글자를 빠뜨리거나 한자를 섞어 씀. 한자가 섞인 답은 서버가 다시 만들고, 반복되는 표현("교훈을탕으로", "전離")은 바로 고침. 다른 글자 누락이나 어색한 번역어는 자동으로 잡지 못함
- FR-03의 전문 용어는 목록으로 보여 줌. 초록 위 말풍선은 아직 없음
- FR-04는 11개 분야 논문과 연구실 8곳에서 확인함 ([api-test.md](api-test.md)). 인문·예술 논문은 공개 초록이 드물어 AI가 읽지 못하는 경우가 많음. 연구실 질문은 논문·특허·과제의 제목만 읽음

## 10. PRD 기능과 구현 상태 (2026-12-22)

| PRD | 기능 | 상태 | 연결된 API |
|---|---|---|---|
| FR-01 | 교수별 연구 자료 모아보기 | 동작. 자료가 연결되지 않은 연구실이 많음 | `lc_api` |
| FR-02 | 기간 선택과 연구실 비교 | 동작 (최대 3곳) | `lc_api` (yearly) |
| FR-03 | 3줄 요약·문장별 번역·사전 지식·용어 | 동작. 용어 말풍선은 없음 | `ai-read` |
| FR-04 | 자료에 근거한 질문·답변 (논문·연구실) | 동작 | `ai-read` (ask) |
| FR-05 | 유사 논문·실제 논문 검색 | 유사 논문 추천은 동작. 초록을 넣어 연구실을 찾는 기능은 확인하지 않음 | 내장 자료 |
