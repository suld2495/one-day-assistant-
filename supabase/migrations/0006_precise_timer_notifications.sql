-- Keep live check-ins aligned with the second the timer was started.
-- Legacy timers whose recorded start does not match the slot keep minute precision.
create or replace function expected_notifications(owner_id uuid)
returns table(block_id uuid,kind text,at_time timestamptz,heading text,message text,url text)
language sql stable set search_path=public as $$
 with prefs as (select * from user_settings where user_id=owner_id),
 days as (select (now() at time zone 'Asia/Seoul')::date+n as day from generate_series(0,7) n),
 blocks as (
   select b.id,b.id as real_id,b.date,b.title,b.start_min,b.end_min,b.status,
     case when b.status='in_progress' and b.end_min<1440
      and date_trunc('minute',b.actual_start_at at time zone 'Asia/Seoul')=b.date+make_interval(mins=>b.start_min)
      then b.actual_start_at-date_trunc('minute',b.actual_start_at)
      else interval '0' end as timer_offset
   from schedule_blocks b where b.user_id=owner_id and b.status in ('scheduled','in_progress')
    and b.date >= (now() at time zone 'Asia/Seoul')::date
   union all
   select recurrence_uuid(r.id,d.day),null,d.day,r.title,r.start_min,r.start_min+r.duration_min,'scheduled',interval '0'
   from recurring_rules r cross join days d where r.user_id=owner_id and r.is_active
    and (r.starts_on is null or r.starts_on<=d.day) and extract(dow from d.day)::int=any(r.days_of_week)
    and not exists(select 1 from schedule_blocks b where b.user_id=owner_id and b.date=d.day and b.recurring_rule_id=r.id)
 ), candidates as (
 select b.real_id,b.date,x.kind,x.m,b.title,x.message,'/timer/'||b.id as url,
   case when x.kind='end_checkin' then b.timer_offset else interval '0' end as time_offset
 from blocks b cross join prefs s cross join lateral (values
  ('start_soon',b.start_min-s.notify_before_min,s.notify_before_min||'분 뒤 시작해요',s.notify_before_min>0 and b.status='scheduled'),
  ('end_checkin',b.end_min,'예정 종료 시각이에요. 끝났나요?',s.notify_end_checkin)
 ) x(kind,m,message,enabled) where x.enabled and x.m between s.active_start_min and s.active_end_min
 union all
 select null,d.day,'evening_close',s.notify_evening_min,'이브닝 1분 마감','오늘 남은 일을 정리할까요?','/today?modal=evening',interval '0'
 from days d cross join prefs s where s.notify_evening_enabled
 )
 select real_id,kind,(date+make_interval(mins=>m)+time_offset) at time zone 'Asia/Seoul',title,message,url from candidates
$$;

revoke all on function public.expected_notifications(uuid) from public,anon,authenticated;
select public.refresh_notification_jobs(user_id) from public.user_settings;
