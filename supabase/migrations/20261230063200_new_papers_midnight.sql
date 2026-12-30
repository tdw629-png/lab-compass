-- 새 논문 추가 시각을 매일 15:00 UTC(한국 시간 자정)로 변경
select cron.schedule('new-papers-daily', '0 15 * * *', 'select private.invoke_new()');
