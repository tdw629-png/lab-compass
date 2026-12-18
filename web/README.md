# 랩나침반 웹사이트 (Claude 아티팩트판)

- 주소: https://claude.ai/artifact/Vh6yBSk9h4xBnj8Pjqiz8s (소유자 전용, 공유는 claude.ai에서 설정)
- 데이터: Supabase `lab-compass`를 Claude의 Supabase 커넥터(`execute_sql`)로 실시간 조회. 숫자는 `lab_stats`·`lab_yearly`가 계산
- AI: 논문 3줄 요약·문장별 번역·사전 지식·질문하기, 컨택 메일 초안은 Claude(sample)로 생성. 초록이 없는 논문은 웹에서 초록을 찾아 읽음
- 화면: 연구실 찾기 · 연구실 상세(기간 선택, 실적 카드, 연도별 차트, 논문·특허·과제 탭) · 비교·컨택(최대 3곳, 비교 표, 연도별 추이, 메일 초안) · 모집공고 · 데이터
- 개인 저장: 비교함·저장 목록·기간은 브라우저 localStorage(`lcw_*`)
- 제한: Supabase 커넥터가 연결된 계정에서만 데이터가 보입니다
