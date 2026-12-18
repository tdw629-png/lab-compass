# 랩나침반 v15 실행 방법

2026-12-18 작업 공간에서 아래 순서대로 실제로 설치·빌드·실행해 확인했습니다 (Node.js 22.23, npm 11).

## 1. 준비

1. GPT 사이트 원본 `lab-compass-site.zip`(v14)의 압축을 풉니다.
2. 이 저장소의 `site-v15/` 안 파일을 같은 경로에 덮어씁니다.
   - `public/reader-79df5b4265ef.js`, `public/supabase-config.js`, `worker/shell.txt`, `handoff/schema.json`
3. 예전 화면 파일 `public/reader-c57aa55f8769.js`를 지웁니다.

## 2. 설치·빌드·검사·실행

```bash
cd lab-compass-site
npm run install:ci          # package-lock 기준 설치 (393개 패키지)
npm run build               # dist/client, dist/server 생성
node handoff/check-worker.mjs   # "OK: Worker routes, empty storage stub, HTML checksum, reader and 79 catalog assets"
npm start                   # http://127.0.0.1:8787
```

## 3. 확인 결과 (2026-12-18)

| 항목 | 결과 |
|---|---|
| 설치 | 성공 (393개 패키지, 14초) |
| 빌드 | 성공 |
| 사이트 검사 스크립트 | OK (Worker 경로, HTML 체크섬, reader, 자료 79개) |
| 첫 화면 | `http://127.0.0.1:8787/` 200, `supabase-config.js`와 `reader-79df5b4265ef.js` 로드 |
| Supabase 연동 | 표 11개 모두 source=supabase, 비교 화면 연도별 차트 정상(점 48개), 오류 0건 |

## 4. 배포 (ChatGPT Sites)

- 배포 결과물은 `dist/client`와 `dist/server`입니다.
- 운영 주소 `https://lab-compass-archive.workspace-366681.chatgpt.site`는 소유자 전용이며, 사이트를 만든 ChatGPT 대화에서 v15 파일을 반영해 다시 배포해야 Supabase 연동이 적용됩니다.

## 5. Supabase 연결 값

- `public/supabase-config.js`에 Supabase URL과 publishable(공개용) 키가 있습니다. RLS로 읽기만 허용됩니다.
- 값을 비우면 사이트는 내장 압축 자료(`public/data/*.bin`)만 사용합니다.
