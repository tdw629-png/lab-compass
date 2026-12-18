# 랩나침반 아티팩트판 (GPT 사이트 디자인 그대로)

GPT로 만든 사이트(site-v15)의 화면 코드와 스타일을 그대로 쓰고, DB 연결만 Claude 아티팩트 환경에 맞게 바꾼 버전입니다.

- index.html: worker/shell.txt와 같음(스크립트 경로를 상대 경로로, lcmcp.js 추가)
- lcmcp.js: Supabase 커넥터(execute_sql)로 site_rows와 같은 행을 2,500행씩 나눠 읽음. lab_yearly 조회
- reader.js: site-v15 reader에서 dbFetch·LCTrend 조회를 lcmcp.js로 바꾸고, data/*.bin 대신 data/*.b64.txt(같은 내용의 base64)를 읽음
- data/*.b64.txt는 저장소에 넣지 않음: `for f in site-v15/public/data/*.bin; do base64 -w0 "$f" > web-gpt/data/$(basename "$f" .bin).b64.txt; done`
- 아티팩트에서 동작하지 않는 기능: 기기 내 AI(모델 다운로드), PDF 저장·인쇄, 외부 API(특허 원문, 원문 PDF)
