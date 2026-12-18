# 랩나침반 v15 — Supabase 연동 변경분

GPT 사이트(v14, lab-compass-site.zip)에 아래 파일을 덮어쓰면 v15가 됩니다.

## 사이트 변경 (lab-compass-site-v15/)
- public/reader-79df5b4265ef.js : fetchTable(t)가 교수·논문·특허·과제·공고·학교 표(2,3,6,7,11,12,13,15,16,17,18)를
  Supabase RPC site_rows로 먼저 읽고, 10초 안에 실패하면 내장 data/*.bin으로 대체 (화면 결과 동일)
- public/supabase-config.js : Supabase 주소와 publishable(공개용) 키. RLS로 읽기만 허용
- 첫 화면: 내장 자료 해제와 DB 요청을 동시에 시작, 받은 DB 응답은 브라우저 Cache Storage(lc-db-v1)에 저장해 재방문 시 즉시 표시 후 뒤에서 갱신, 일시적 실패는 1회 재시도
- 비교·컨택 화면: 연도별 실적 꺾은선 차트(논문·특허·과제, 최근 5년·10년·전체) 추가 — Supabase 뷰 lab_yearly 사용
- worker/shell.txt : supabase-config.js와 새 reader 파일을 불러오도록 script 태그 변경, 추이 차트 스타일 추가
- handoff/schema.json : reader 파일명 갱신
- 기존 public/reader-79df5b4265ef.js는 삭제하세요. 단일 HTML(index.html)은 갱신하지 않았습니다.

## DB (supabase/migrations/)
- labs, lab_items, notices, schools 테이블 추가, papers·patents·projects 확장
- lab_stats(기간별 실적), lab_yearly(연도별 실적 뷰), site_rows(사이트용 표 내보내기)

## 데이터 이전 스크립트 (scripts/)
1. node scripts/dump.mjs <lab-compass-site 경로> site.json   (Node 22.15 이상, 압축 자료 해독)
2. python3 scripts/transform.py site.json csv                  (테이블별 CSV 생성)
3. python3 scripts/load.py                                      (일회용 적재 함수로 업로드)
