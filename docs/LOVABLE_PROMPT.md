# Lovable에 붙여 넣을 프롬프트 (DEV-04 프론트엔드 연결)

아래 순서대로 Lovable 채팅에 한 단계씩 붙여 넣으세요. 각 단계가 끝나면 화면에서 확인한 뒤 다음 단계로 넘어갑니다.

---

## 1단계 — 외부 Supabase 연결과 파일 추가

```
이 프로젝트는 Lovable Cloud 대신 외부 Supabase 프로젝트를 사용해.
- Supabase URL: https://fhlxrvdcauwvvumgcokp.supabase.co
- Publishable key는 내가 환경변수 VITE_SUPABASE_PUBLISHABLE_KEY로 넣을게. 코드에 키 값을 직접 쓰지 마.
- 로그인·회원가입 기능은 만들지 마. 비교함·내 연구실함·메모·기간 설정은 지금처럼 localStorage에 둬.

내가 첨부하는 파일 3개를 그대로 추가해 줘. 내용은 바꾸지 마.
- src/integrations/supabase/client.ts
- src/integrations/supabase/types.ts
- src/lib/labApi.ts
@supabase/supabase-js 패키지가 없으면 설치해 줘.
```

## 2단계 — 홈 검색과 연구실 상세 (FR-01)

```
홈 검색창과 연구실 상세 페이지를 src/lib/labApi.ts 함수로 바꿔 줘. 기존 예시 데이터 배열은 지우지 말고, API가 실패했을 때만 쓰는 대체 데이터로 남겨 둬.
- 검색: searchProfessors(q). 결과마다 이름, 소속, 논문 수를 보여 줘서 동명이인을 고를 수 있게 해 줘.
  ok가 false면 message를 안내 문구로 보여 주고 "다시 시도" 버튼을 붙여 줘. data가 있으면 그 목록도 함께 보여 줘.
- 상세 페이지 진입: loadProfessorPapers(authorId), getPatents(authorId), getProjects(authorId), getPapersByYear(authorId)를 동시에 호출해.
- 실적 카드 4개(논문 수, 피인용 수, 특허 수, 진행 중 과제 수)는 반드시 getStats([authorId], 기간) 결과 숫자를 그대로 써. 화면에서 직접 세거나 AI로 만들지 마.
- 논문·특허·과제 항목마다 sourceBadge(source)로 출처 배지를 붙여 줘. tone이 "sample"이면 회색 "예시 데이터" 배지야.
- 과제 기간 간트 막대에 올해 표시선을 넣고, 비교 표에는 latest_project_end(가장 늦은 과제 종료 연도)를 보여 줘.
- 로딩 중·데이터 없음·오류 상태마다 빈 화면 대신 안내 문구와 다음 행동 버튼을 보여 줘.
```

## 3단계 — 실적 기간 선택과 비교 (FR-02)

```
실적 기간 선택(최근 1년, 3년, 5년, 전체, 직접 선택)을 periodToYears(key, custom)로 연도 범위로 바꾸고,
상세 페이지 실적 카드와 비교·컨택 화면의 비교 표·레이더 차트·꺾은선 차트를 모두 getStats(비교함 authorId 배열, 기간) 결과로 다시 그려 줘.
- 항목별 최고값은 bestBy(rows, "paper_count") 같은 식으로 구해서 강조해 줘.
- 선택한 기간과 비교함 목록은 localStorage에 저장해서 새로고침해도 유지되게 해 줘.
- 기간을 바꿨을 때 1초 안에 다시 그려지도록 같은 기간의 결과는 화면 상태에 잠깐 보관해 줘.
```

## 4단계 — 연구실 찾기의 Crossref 실제 논문 검색 (FR-05)

```
연구실 찾기 화면의 "실제 논문 검색"을 searchCrossref(q, { author, from, to })로 바꿔 줘.
- 결과 카드에 제목, 저자, 연도, 학술지, 피인용 수, Crossref 출처 배지, 원문 링크(url)를 보여 줘.
- 결과가 0건이면 "검색 결과가 없어요", 실패하면 message와 다시 시도 버튼을 보여 줘.
```

## 5단계 — 자료 읽기 AI (FR-03, FR-04)

```
자료 읽기 화면의 AI 패널을 getAiResult(paperId, kind)와 askPaper(paperId, question)로 바꿔 줘.
- 3줄 요약 탭: kind "summary" → { what, how, found }를 "무엇을 / 어떻게 / 무엇을 알아냈나" 세 줄로 표시
- 번역 탭: kind "translation" → [{ idx, en, ko }]를 영어·한국어 문장별로 나란히 표시
- 사전 지식 탭: kind "prerequisites" → [{ term, explain }] 카드 3~5개
- 초록 전문 용어 말풍선: kind "glossary" → [{ term, explain }]의 term이 초록에 나오면 밑줄과 말풍선
- 질문하기 탭: askPaper 결과의 answer를 말풍선으로, evidence의 label(예: "초록 3번째 문장")을 근거로 표시하고, 근거를 누르면 원문 해당 문장을 강조해 줘.
  found가 false면 근거 없이 answer만 보여 줘. 빈 질문이면 전송 버튼을 비활성화하고 "질문을 입력해 주세요"를 보여 줘.
- AI가 생성 중일 때는 로딩 애니메이션을, ok가 false면 message를 보여 줘.
```

---

## 확인 체크리스트 (Day 04 활동지 8 테스트)

- TC-01: 교수를 검색하고 상세에 들어간 뒤 Supabase Table Editor의 professors·papers에 행이 생겼는지 확인
- TC-02: 같은 교수 상세를 새로고침해 바로 뜨는지 확인. Edge Function 로그에서 Semantic Scholar 재호출이 없어야 함
- TC-03: 빈 검색어나 공백으로 검색해 안내 문구가 뜨고 DB에 빈 행이 생기지 않는지 확인
- TC-06: 브라우저 개발자 도구 Network에서 Offline으로 바꾸고 검색해 안내 문구와 다시 시도 버튼이 뜨는지 확인
