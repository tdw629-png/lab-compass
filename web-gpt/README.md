# 랩나침반 아티팩트판 (GPT 사이트 디자인 그대로)

GPT로 만든 사이트(site-v15)의 화면 코드와 스타일을 그대로 쓰고, DB 연결만 Claude 아티팩트 환경에 맞게 바꾼 버전입니다.

- index.html: worker/shell.txt와 같음(스크립트 경로를 상대 경로로, lcmcp.js 추가)
- lcmcp.js: Supabase 커넥터(execute_sql)로 site_rows와 같은 행을 2,500행씩 나눠 읽음. lab_yearly 조회
- reader.js: site-v15 reader에서 dbFetch·LCTrend 조회를 lcmcp.js로 바꾸고, data/*.bin 대신 data/*.b64.txt(같은 내용의 base64)를 읽음
- data/*.b64.txt는 저장소에 넣지 않음: `for f in site-v15/public/data/*.bin; do base64 -w0 "$f" > web-gpt/data/$(basename "$f" .bin).b64.txt; done`
- 아티팩트에서 동작하지 않는 기능: 기기 내 AI(모델 다운로드), PDF 저장·인쇄, 외부 API(특허 원문, 원문 PDF)

## 2026-12-18 추가 기능 (아티팩트판)
- 원문 보기: `request_original`·`request_resolve` DB 함수 → Edge Function `original-fetch`가 공개 원문만 받아 `original_cache`에 잠시(24시간, 최대 150MB) 담고, 사이트가 커넥터로 읽어 내장 PDF 뷰어에 표시. 동시 받기 3건 제한, 공개 원문 없는 자료는 7일간 재조회 안 함.
  - 원문 출처: 등록 원본(`original_files`), PubMed Central 공개 논문(`original_candidates`), OpenAlex 공개(OA) 원문, Google Patents 공보
- 연구 성과 분야별 보기: `research_field_index`(행당 분야 코드 한 글자)로 논문·특허·과제 거르기
- 공개 원문 표시: `research_oa_index`로 목록의 "원본 파일 확인"에 공개 원문 포함 (식품 분야부터)
- AI 답변: 보는 사람의 Claude(sample 기능)로 답변
- 저장·인쇄: downloads 기능으로 저장, 인쇄 버튼은 PDF 저장으로 대체
- 데이터: 사이트 전 자료를 DB에 적재(`research_tables`·`research_chunks`·`research_rows` 뷰). 직접 모은 자료는 Supabase Table Editor에서 `collect_1_labs` 등 보기를 CSV로 내보내 조사한 뒤, 결과 CSV(kind,target,field,value,source_url)를 `chatgpt_import`에 가져오면 자동 반영(결과: `collect_results`)
- DB 구조: `supabase/snapshots/20261218_additions.sql`

## 2026-12-24 첫 화면과 재방문 속도
- PDF 도구를 reader.js에서 `pdf-lib.js`, `pdf-maps.js`로 분리. PDF를 처음 열 때만 받음 (내용을 바꾸면 reader.js 안의 `?v=` 값도 바꿀 것)
- 첫 화면 그림을 `flask.webp`로 변환. 첫 자료(`data/0.b64.txt`)는 index.html에서 미리 받기 시작
- 브라우저에 저장한 DB 자료는 6시간 동안 다시 받지 않음(reader.js의 `LCDB_FRESH`). 모집 공고(2, 3번 표)는 접속할 때마다 받음
- 모의 시험(압축 전송 기준): 첫 방문 8,152KB → 4,457KB, 6시간 안 재방문의 DB 요청 15회 → 2회

## 2026-12-28 연구 주제 동향 (외부 공개 데이터)
- `fieldtrend.js`: 연구실·논문 상세 화면의 "연구 주제 동향" 칸. 연결된 논문의 주제를 OpenAlex(CC0, 키 없음)에서 찾아 최근 10년 논문 수(한국·세계)와 최근 5년 국내 기관을 표시
- 이용자가 칸을 열 때만 브라우저에서 조회(주제 하나에 5~7회, 1회 0.0001달러). 결과는 브라우저에 7일 저장. DB와 서버는 쓰지 않음
- 연결된 논문이 있는 연구실과 모든 논문 상세에 표시. 아티팩트판은 외부 API를 부를 수 없어 표시하지 않음
- 없애려면 index.html의 `fieldtrend.js` 줄만 지우면 됨

## 2026-12-28 논문 상태 확인 (외부 공개 데이터)
- `papercheck.js`: 논문 상세 화면의 "논문 상태 확인" 칸. DOI로 Crossref(키 없음)를 조회해 철회·정정 공지(Retraction Watch 기록 포함), 연구비 지원기관, 이용 조건(라이선스)을 표시
- 논문을 열 때 브라우저에서 한 편에 한 번만 조회. 피인용 수·초록을 찾는 `crossrefData`와 같은 응답을 나눠 씀. DB와 서버는 쓰지 않음
- 제목이 DOI 기록과 맞을 때만 철회 논문으로 처리(원문 자동 열기 중지). 제목이 다르면 확인 안내만 표시
- 아티팩트판은 외부 API를 부를 수 없어 표시하지 않음. 없애려면 index.html의 `papercheck.js` 줄만 지우면 됨

## 2026-12-29 논문 인용 수·철회 공지 자동 수집
- `citations.js`: 연구실 상세의 "논문 인용 현황" 칸과, 인용 수가 비어 있던 논문 목록의 "인용 N회". 원래 있던 인용 수는 바꾸지 않음
- 값은 Edge Function `collect-crossref`가 30분마다 DB에 저장한 것(`lc_crossref`, `lc_crossref_lab` 함수로 읽음). DB에 연결하지 못하면 이 칸만 나오지 않음
- `admin.html`, `admin.js`: 수집 관리 화면. 메뉴에 링크하지 않으며 관리자만 볼 수 있음. 방문자는 지금처럼 로그인 없이 사용
- 없애려면 index.html의 `citations.js` 줄만 지우면 됨. 자세한 내용은 [자동 수집](../docs/auto-collect.md)
- `openaccess.js`: 논문 목록의 "원문 바로 보기"·"출판사 무료 원문" 표시와 "원본 파일 확인" 거르기. 값은 Edge Function `collect-oa`가 5분마다 확인한 것(`lc_oa_flags`). DB에 연결하지 못하면 `lcmcp.js`의 기존 표시를 씀. 없애려면 index.html의 `openaccess.js` 줄만 지우면 됨

## 2026-12-30 연구실 탐색 Agent
- `agent.js`: 홈 검색창 아래 버튼. 관심 주제·지역·희망 과정을 받아 연구실 후보를 최대 5곳까지 근거와 함께 정리
- 도구 4개(연구실 찾기, 모집 공고 확인, 최근 3년 실적 조회, AI 요약)만 읽기 전용으로 사용. 문장 이해와 요약할 후보는 AI(서버 함수 `lab-agent`)가 고르고, 순서가 정해진 단계는 바로 실행. AI가 실패하거나 끄면 정해진 규칙으로 실행
- 한도: 도구 8회, 60초, 재시도 1회, AI 요약 2곳. 비교함 담기와 지역 조건 변경은 버튼을 눌러야 실행
- 기존 함수(`profile`, `lookups`, `LCMCP.yearly`, `LCAI.askLab`)를 그대로 씀. 새로 추가한 것은 `lab-agent`와 호출 횟수 표 `agent_usage`(1분 8회, 하루 600회). AI 판단만 끄려면 `LC_SUPABASE`에 `agentAI: false`. 시험 결과는 [agent-test.md](../docs/agent-test.md). 없애려면 index.html의 `agent.js` 줄만 지우면 됨
