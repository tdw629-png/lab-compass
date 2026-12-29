-- 정기 수집을 1시간에서 30분 간격으로 바꾼다(매시 12분, 42분). 같은 이름이라 기존 예약이 교체된다.
select cron.schedule('crossref-hourly', '12,42 * * * *', $$select private.invoke_collect('{"mode":"hourly"}')$$);
