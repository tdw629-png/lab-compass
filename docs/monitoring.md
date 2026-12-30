# 운영 모니터링 (2026-12-30)

관리자 화면: https://labcompass-kr.github.io/monitor.html (수집 관리 `admin.html`과 같은 계정)

## 1. 항목과 기준

| 항목 | 고른 이유 | 정상 | 경고 | 위험 |
|---|---|---|---|---|
| DB 용량 | 440MB를 넘으면 공개 원문 확인이 멈추고, 무료 한도는 500MB | 430MB 미만 | 430MB 이상 | 440MB 이상 |
| 자동 수집 | 인용 수, 공개 원문, PMC 원문, 새 논문 네 작업이 자료를 채움 | 아래에 드는 작업이 없음 | 정상 종료가 끊긴 지 원문 확인(2종) 30분, 인용 수 90분, 새 논문 26시간 이상. 또는 24시간 실패율 10% 이상이고 2번 이상 | 끊긴 지 2시간, 4시간, 50시간 이상. 또는 실패율 30% 이상이고 2번 이상. 또는 자동 실행 꺼짐 |
| 방문자 오류율 | 이용자가 실제로 겪은 문제 | 24시간 기록 중 오류 3% 미만 | 3% 이상이고 2건 이상 | 10% 이상이고 3건 이상 |

값을 받지 못하면 정상으로 보지 않고 "확인 불가"로 표시. 외부 서비스 한도 때문에 일부만 끝난 실행(`partial`)은 실패로 세지 않음. 남은 할 일이 없는 작업은 멈춰 있어도 정상.

## 2. 구성

`collect_logs`, `service_logs`, `cron.job`, 표 크기 → DB 함수 `monitor_snapshot()` → `monitor.js` → `monitor-rules.js`(판정, 원인, 개선 방법) → 화면

| 파일 | 내용 |
|---|---|
| `supabase/migrations/20261230081000_monitor_snapshot.sql` | 상태값을 읽는 함수. 관리자가 아니면 null, 로그인하지 않으면 실행 불가 |
| `web-gpt/monitor-rules.js` | 기준과 판정. 기준은 맨 위 `LIMIT`에서 바꿈 |
| `web-gpt/monitor.html`, `web-gpt/monitor.js` | 관리자 화면. 열어 두면 1분마다 새로 확인 |
| `web-gpt/monitor-samples.js` | "상황 시험"용 가짜 자료 |
| `web-gpt/monitor-rules.test.mjs` | 자동 시험(공개 사이트에는 올리지 않음) |

기존 파일, 표, 함수는 바꾸지 않음.

## 3. 시험

`node --test web-gpt/monitor-rules.test.mjs` (13개)

화면은 `monitor.html` 아래쪽 "상황 시험"에서 로그인 없이 볼 수 있음.

## 4. 한계

화면을 열어야 볼 수 있고 메일 같은 알림은 보내지 않음. DB가 아예 멈추면 값을 읽을 수 없어 안내문만 나옴.

## 5. 되돌리기

위 화면 파일을 지우고 `drop function public.monitor_snapshot();` 실행.
