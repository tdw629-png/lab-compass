---
id: LC-OPS-001
title: 운영자 오류 대응 안내서
type: operations
version: 1.0.0
updated: 2026-12-31
access: admin
---
# 운영자 오류 대응 안내서

## 운영 상태 확인 기준
<!-- keywords: 모니터링, 정상, 경고, 위험, 기준, DB 용량, 오류율
source: docs/monitoring.md::440MB 이상
source: web-gpt/monitor-rules.js::db: { warn: 430, bad: 440, max: 500 }
status: verified -->
운영 모니터링 화면(monitor.html)에서 관리자 계정으로 확인합니다.

- DB 용량: 430MB 이상 경고, 440MB 이상 위험, 무료 한도 500MB
- 방문자 오류율(24시간): 3% 이상이고 2건 이상이면 경고, 10% 이상이고 3건 이상이면 위험
- 자동 수집: 원문 확인 30분, 인용 수 90분, 새 논문 26시간 넘게 정상 종료가 없으면 경고

값을 받지 못하면 '확인 불가'로 표시합니다. 알림 메일은 보내지 않으므로 화면을 직접 열어야 합니다.

## DB 용량이 기준을 넘었을 때
<!-- keywords: DB 용량, 440MB, 임시 원문, 정리, 수집 중단
source: docs/monitoring.md::임시 원문 보관 상한을 25MB로 낮추고
source: web-gpt/monitor-rules.js::vacuum full public.original_cache
status: verified -->
440MB를 넘으면 공개 원문 확인이 멈추고, 470MB를 넘으면 새 논문 추가가 멈춥니다. 줄어들면 다음 실행부터 다시 돕니다.

1. 모니터링 화면에서 큰 표를 확인합니다.
2. 임시 원문의 빈자리가 크면 `vacuum full public.original_cache;`를 실행합니다. 실행하는 몇 초 동안 원문 열기가 멈춥니다. 매일 새벽 4시 10분에도 자동으로 정리합니다.
3. 줄일 자료가 없으면 유료 요금제로 용량을 늘리는 방법을 검토합니다.

논문·연구실 자료를 임의로 지우지 마세요. 95번 표(새 논문)는 행 순서가 논문 번호라 행을 지우거나 끼워 넣으면 안 됩니다.

## 자동 수집이 멈추거나 실패할 때
<!-- keywords: 자동 수집, Cron, 실패, 재수집, Crossref, partial
source: docs/auto-collect.md::실패하면 1초, 3초, 9초
source: web-gpt/admin.html::실패한 논문 다시 받기
source: web-gpt/monitor-rules.js::Cron에서 작업을 다시 켜세요
status: verified -->
1. 수집 관리 화면(admin.html)에서 최근 기록과 오류를 봅니다.
2. 자동 실행이 꺼져 있으면 Supabase의 Integrations > Cron에서 다시 켭니다.
3. 인용 수 수집은 '실패한 논문 다시 받기' 또는 DOI 입력으로 다시 받습니다. DOI는 한 번에 최대 200개입니다.
4. 원인이 분명하지 않으면 Edge Functions 로그를 확인합니다.

외부 서비스 한도로 일부만 끝난 실행은 `partial`로 기록하고 다음 실행에서 이어갑니다. 실패로 세지 않습니다.

## AI 기능 오류 코드
<!-- keywords: 오류 코드, 400, 404, 422, 429, 502, 503, ai-read
source: docs/api-spec.md::503 | Gemini 키 미설정
source: supabase/functions/ai-read/index.ts::ai_not_configured
status: verified -->
논문·연구실 AI 함수(ai-read)의 응답 코드입니다.

- 400: 논문 번호나 질문이 비었거나 형식 오류, 초록이 너무 김
- 401: 인증 헤더 없음
- 404: 저장된 논문이 없고 초록도 보내지 않음
- 422: 초록이나 연구실 자료가 없음
- 429: 이용 한도 초과
- 502: Gemini 오류. 서버가 최대 4번 시도한 뒤 반환
- 503: Gemini 키 미설정, 호출 제한 확인 실패, DB 읽기 실패

503이 이어지면 서버 비밀값에 AI 키가 등록되어 있는지 확인합니다. 키 값은 문서, 로그, 질문에 적지 않습니다.

## Agent의 AI 판단만 끄기
<!-- keywords: Agent 끄기, agentAI, LAB_AGENT_AI, 비활성화
source: supabase/functions/lab-agent/index.ts::LAB_AGENT_AI
source: web-gpt/agent.js::agentAI: false
source: supabase/migrations/20261230014000_agent_plan_limit.sql::>= 8 then return 'minute'
status: verified -->
AI 판단 호출은 전체 1분 8회, 하루 600회, IP당 1시간 200회까지입니다. 한도를 넘거나 실패하면 정해진 규칙으로 자동 전환되므로 Agent는 계속 동작합니다.

AI 판단만 끄려면 서버 설정 `LAB_AGENT_AI`를 `off`로 하거나 사이트 설정에 `agentAI: false`를 넣습니다. Agent 전체를 없애려면 index.html에서 agent.js를 부르는 줄을 지웁니다.

## 추가 기능을 되돌리는 방법
<!-- keywords: 되돌리기, 롤백, 비활성화, 스크립트 제거
source: web-gpt/README.md::없애려면 index.html의 `citations.js` 줄만 지우면 됨
source: docs/logging.md::수집이 바로 멈춥니다
status: verified -->
아래 기능은 서로 독립된 파일이라 index.html에서 해당 스크립트 줄만 지우면 꺼집니다.

- 인용 현황: citations.js
- 공개 원문 표시: openaccess.js
- 연구 주제 동향: fieldtrend.js
- 논문 상태 확인: papercheck.js
- 서비스 로그: log.js
- 연구실 탐색 Agent: agent.js

자동 수집은 Supabase Cron에서 작업별로 멈춥니다.
