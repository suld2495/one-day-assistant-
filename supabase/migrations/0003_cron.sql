-- In Supabase Vault create haruflow_origin (HTTPS origin) and haruflow_cron_secret
-- (identical to the server's CRON_SECRET). The URL and secret never enter browser bundles.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault;
select cron.schedule('haruflow-notification-horizon','5 15 * * *',
  $$select public.refresh_notification_jobs(user_id) from public.user_settings$$);
select cron.schedule('haruflow-push-dispatch','* * * * *',$$
 select net.http_post(url:=rtrim(origin.decrypted_secret,'/')||'/api/push/dispatch',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token.decrypted_secret),
  body:='{}'::jsonb,timeout_milliseconds:=50000)
 from vault.decrypted_secrets origin cross join vault.decrypted_secrets token
 where origin.name='haruflow_origin' and token.name='haruflow_cron_secret'
$$);
