---
id: LC-FEAT-001
title: 주요 기능 설명서
type: feature
version: 1.0.0
updated: 2026-12-31
access: public
---
# 주요 기능 설명서

## 연구실 상세 화면
<!-- keywords: 연구실 상세, 연결 자료, 전공, 연구 분야, 재직
source: web-gpt/reader.js::function displayDetail(k,y)
source: web-gpt/reader.js::부임 전 실적과 공동연구도 포함될 수 있습니다
status: verified -->
연구실을 누르면 전공·연구 분야, 분야별 실적, 연결 자료를 볼 수 있습니다. 연결 자료는 논문·학회 발표, 특허, 과제·보고서, 연구생 모집 공고, 구성원과 진로 등으로 나뉩니다. 같은 대학의 다른 연구실, 논문, 입학 일정으로도 이동할 수 있습니다.

실적에는 부임 전 실적과 공동연구가 포함될 수 있습니다. 강의·논문 지도 기록만으로 정리한 곳은 현재 재직 여부를 확인할 수 없습니다.

## 특허 후보(동명이인 확인 필요)
<!-- keywords: 특허 후보, 동명이인, 발명자
source: web-gpt/reader.js::특허 건수와 순위에는 넣지 않았어요
status: verified -->
발명자 이름과 출원 대학이 같은 특허를 자동으로 찾은 결과입니다. 같은 이름의 다른 사람일 수 있어 특허 건수와 순위에는 넣지 않습니다. 특허 원문에서 본인의 특허인지 확인하세요.

## 연도별 실적 추이와 비교 그래프
<!-- keywords: 추이, 그래프, 차트, 평균 피인용, Q1, 레이더
source: web-gpt/reader.js::const LCTrend=
source: web-gpt/reader.js::'논문·발표','평균 피인용','Q1·Q2 비율','등록 특허','연구 과제'
status: verified -->
비교 그래프는 논문·발표, 평균 피인용, Q1·Q2 비율, 등록 특허, 연구 과제의 다섯 항목을 비교합니다. 연도별 추이는 사이트에 연결된 자료 기준이며 과제는 시작 연도로 셉니다.

숫자는 AI가 만들지 않고 저장된 자료를 집계한 값입니다. 자료가 연결되지 않은 연구실은 그래프가 비어 있을 수 있습니다.

## 논문 AI 읽기: 요약·번역·개념·용어
<!-- keywords: 3줄 요약, 초록 번역, 알아둘 개념, 전문 용어, AI
source: web-gpt/lcmcp.js::[/^3줄 요약/, 'summary']
source: supabase/functions/ai-read/index.ts::학생 눈높이로 3줄 요약하라
status: verified -->
논문 화면의 '자료에 질문'에서 사용합니다.

- 3줄 요약해 줘: 무엇을 연구했는지, 어떻게 했는지, 무엇을 알아냈는지
- 초록 번역해 줘: 초록을 문장별로 한국어 번역
- 먼저 알아둘 개념은?: 읽기 전에 알아둘 개념 3~5개
- 전문 용어 설명해 줘: 초록에 나온 용어 설명

공개 초록이 있거나 초록을 직접 입력한 논문에서만 동작합니다. AI는 Google Gemini를 사용합니다.

## 논문에 질문하기
<!-- keywords: 질문, 근거, 근거 문장, 답변, 근거 찾기
source: web-gpt/reader.js::외부 전송 없이 관련 문장을 찾습니다
source: supabase/functions/ai-read/index.ts::근거로 쓴 자료 번호를 evidence에 적는다
status: verified -->
논문에 대해 500자까지 질문할 수 있습니다. 답변에는 근거로 쓴 초록 문장이나 원문 위치가 최대 4개까지 표시됩니다.

- AI 답변: 초록과 선택한 자료의 관련 부분을 AI가 읽고 답합니다.
- 근거 찾기: AI에 보내지 않고 자료에서 관련 문장을 찾아 줍니다.

인용 수, 학술지, 저자, DOI처럼 값이 정해진 질문은 AI 대신 저장된 기록으로 답합니다.

## 연구실에 질문하기
<!-- keywords: 연구실 질문, 최근 연구, 무엇을 공부, 제목 목록
source: web-gpt/lcmcp.js::async function labSource(k)
source: docs/api-test.md::제목만 읽으므로 연구 결과까지는 답하지 못합니다
status: verified -->
연구실 상세 화면에서 "최근에는 무엇을 연구해?", "들어가려면 무엇을 공부해야 해?"처럼 물을 수 있습니다. AI는 연구 주제와 연결된 논문·특허·과제·모집 공고의 제목만 읽습니다. 따라서 연구 결과의 세부 내용은 답하지 못합니다.

연구비, 분위기, 합격 가능성처럼 자료에 없는 내용은 확인할 수 없다고 답합니다. 연결된 자료가 없는 연구실은 답할 수 있는 내용이 적습니다.

## 연구실 탐색 Agent의 동작 범위
<!-- keywords: Agent, 한도, 연구실 수, 10곳, 도구, 동작 방식, 에이전트
source: web-gpt/agent.js::const LIMIT = { calls: 8, ms: 150000
source: web-gpt/agent.js::const TOOLS = {
source: web-gpt/agent.js::Agent는 자료를 읽기만 하고
status: verified -->
Agent는 네 가지 일만 합니다. 연구실 찾기, 모집 공고 확인, 최근 3년 실적 조회, AI 연구 요약입니다. 모두 읽기 전용입니다.

- 후보는 1~10곳 중에서 선택(기본 5곳), AI 요약을 켜면 후보를 모두 요약. 연결된 논문·특허·과제가 없는 곳은 연구 주제만 보고 요약
- 한 번 실행에 도구 호출 8회, 2분 30초까지
- 비교함 담기와 전국 재검색은 이용자가 버튼을 눌러야 실행

결과 순서는 주제가 맞는 정도와 자료 유무로 정하며 연구실의 우열을 뜻하지 않습니다. AI를 쓸 수 없으면 정해진 규칙으로 이어서 실행하고 화면에 알립니다.

## 공개 원문 보기
<!-- keywords: 원문 보기, 공개 원문, PDF 저장, 공보, 출처
source: supabase/functions/original-fetch/index.ts::PubMed Central 공개 원문
source: supabase/migrations/20261230081500_original_cache_25mb.sql::interval '24 hours'
source: docs/auto-collect.md::출판사가 자동 수신을 막으면 우회하지 않고
status: verified -->
공개된 논문 원문과 특허 공보를 사이트에서 열 수 있습니다. PubMed Central, Europe PMC, OpenAlex에 공개된 원문, Google Patents의 공보 등을 사용합니다. 출판사가 자동 수신을 막은 논문은 출판사 페이지로 연결합니다.

원문은 이용자가 열 때 받아 임시로만 보관하며, 24시간 동안 쓰지 않으면 지워집니다. 일부 자료는 원본 열람과 저장만 가능하고 번역과 AI 분석은 되지 않습니다.

## 논문 번역 방법
<!-- keywords: 번역, 기기 번역, Gemini 연결, 언어팩, 나란히 보기
source: web-gpt/reader.js::PC용 최신 Chrome에서 언어팩을 설치하거나
source: web-gpt/reader.js::'나란히 보기'
source: web-gpt/reader.js::결제 계정이 연결된 프로젝트입니다
status: verified -->
초록 번역은 '자료에 질문'에서 바로 할 수 있습니다. 원문을 쪽이나 절 단위로 번역할 때는 논문 노트에서 두 방법 중 하나를 고릅니다.

- 기기 번역: 지원되는 브라우저(PC용 최신 Chrome 등)에서 언어팩을 받아 기기에서 번역
- Gemini: 이용자가 본인의 Google 무료 프로젝트를 연결해 번역. 결제 계정이 연결된 프로젝트는 사용할 수 없음

번역한 뒤 '나란히 보기'로 원문과 번역문을 함께 볼 수 있습니다. 번역은 참고용입니다.

## 논문 상태 확인과 인용 수
<!-- keywords: 철회, 정정, 인용 수, 라이선스, Crossref
source: web-gpt/papercheck.js::등록된 철회·정정 공지가 없어요
source: web-gpt/citations.js::실제보다 적을 수 있어요
status: verified -->
논문 화면의 '논문 상태 확인'에서 철회·정정 공지, 연구비 지원기관, 이용 조건을 볼 수 있습니다. 출판사 등록이 늦거나 빠질 수 있습니다. 철회 표시가 있는 논문은 원문을 자동으로 열지 않습니다.

연구실의 '논문 인용 현황'은 DOI가 확인된 논문만 더한 값이라 실제보다 적을 수 있습니다. 인용 수는 분야와 발행 시기에 따라 달라 연구실의 우열을 뜻하지 않습니다.

## 연구 주제 동향
<!-- keywords: 동향, 트렌드, OpenAlex, 국내 기관, 논문 수
source: web-gpt/fieldtrend.js::KEEP = 7 * 864e5
source: web-gpt/README.md::최근 10년 논문 수(한국·세계)와 최근 5년 국내 기관
status: verified -->
연구실과 논문 화면의 '연구 주제 동향'에서 관련 주제의 최근 10년 논문 수(한국·세계)와 최근 5년 국내 기관을 볼 수 있습니다. OpenAlex 공개 자료를 사용하며, 결과는 브라우저에 7일 동안 저장합니다.

주제는 OpenAlex가 자동으로 붙인 분류라 실제 연구 내용과 다를 수 있습니다. 진로 전망을 뜻하지 않습니다.

## 저장되는 정보와 저장되지 않는 정보
<!-- keywords: 개인정보, 저장, 로그, 검색어, IP, 브라우저
source: docs/logging.md::검색어, 질문, 메모, 메일, 파일 이름
source: docs/logging.md::30일 보관
source: docs/TECH_DESIGN.md::2일 지난 기록은 다음 AI 호출 때 삭제
status: verified -->
브라우저에만 저장: 내 연구실함, 비교함, 메모, AI 대화, 최근 본 논문.

서버에 저장: 화면 이동, 기능 실행, 오류 종류 같은 서비스 로그를 30일 동안 보관합니다. 검색어, 질문, 메모, 메일, 파일 이름은 로그에 저장하지 않습니다. AI 사용 횟수를 제한하기 위해 접속 IP를 기록하며, 2일이 지난 기록은 다음 AI 호출 때 삭제합니다.

이 내용은 소스코드와 개발 문서로 확인한 동작이며, 공식 개인정보처리방침은 아닙니다.
