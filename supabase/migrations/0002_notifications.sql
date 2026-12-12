-- A recurrence has the same UUID in the client, the notification queue and the timer URL.
create function recurrence_uuid(rule_id uuid, day date) returns uuid
language sql immutable strict parallel safe as $$
 select (left(rule_id::text,24) || lpad(to_hex(('x'||right(rule_id::text,12))::bit(48)::bigint # to_char(day,'YYYYMMDD')::bigint),12,'0'))::uuid
$$;

alter table recurring_rules add unique(user_id,id);
alter table weekly_tasks add unique(user_id,id);
alter table schedule_blocks add foreign key(user_id,recurring_rule_id) references recurring_rules(user_id,id) deferrable initially deferred;
alter table schedule_blocks add foreign key(user_id,weekly_task_id) references weekly_tasks(user_id,id) deferrable initially deferred;
alter table notification_jobs add column leased_until timestamptz;
alter table notification_jobs add column lease_token uuid;
alter table notification_jobs add column delivered uuid[] not null default '{}';
create unique index notification_identity on notification_jobs(user_id,job_type,target_url,scheduled_at) where status <> 'cancelled';

create function expected_notifications(owner_id uuid)
returns table(block_id uuid,kind text,at_time timestamptz,heading text,message text,url text)
language sql stable set search_path=public as $$
 with prefs as (select * from user_settings where user_id=owner_id),
 days as (select (now() at time zone 'Asia/Seoul')::date+n as day from generate_series(0,7) n),
 blocks as (
   select b.id,b.id as real_id,b.date,b.title,b.start_min,b.end_min,b.status
   from schedule_blocks b where b.user_id=owner_id and b.status in ('scheduled','in_progress')
    and b.date >= (now() at time zone 'Asia/Seoul')::date
   union all
   select recurrence_uuid(r.id,d.day),null,d.day,r.title,r.start_min,r.start_min+r.duration_min,'scheduled'
   from recurring_rules r cross join days d where r.user_id=owner_id and r.is_active
    and (r.starts_on is null or r.starts_on<=d.day) and extract(dow from d.day)::int=any(r.days_of_week)
    and not exists(select 1 from schedule_blocks b where b.user_id=owner_id and b.date=d.day and b.recurring_rule_id=r.id)
 ), candidates as (
 select b.real_id,b.date,x.kind,x.m,b.title,x.message,'/timer/'||b.id as url
 from blocks b cross join prefs s cross join lateral (values
  ('start_soon',b.start_min-s.notify_before_min,s.notify_before_min||'분 뒤 시작해요',s.notify_before_min>0 and b.status='scheduled'),
  ('end_checkin',b.end_min,'예정 종료 시각이에요. 끝났나요?',s.notify_end_checkin)
 ) x(kind,m,message,enabled) where x.enabled and x.m between s.active_start_min and s.active_end_min
 union all
 select null,d.day,'evening_close',s.notify_evening_min,'이브닝 1분 마감','오늘 남은 일을 정리할까요?','/today?modal=evening'
 from days d cross join prefs s where s.notify_evening_enabled
 )
 select real_id,kind,(date+make_interval(mins=>m)) at time zone 'Asia/Seoul',title,message,url from candidates
$$;

create function refresh_notification_jobs(owner_id uuid) returns void
language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,1));
 with expected as materialized (select * from expected_notifications(owner_id)),
 removed as (
 update notification_jobs j set status='cancelled',lease_token=null,leased_until=null
 where j.user_id=owner_id and j.status='pending' and not exists (
 select 1 from expected e where e.kind=j.job_type and e.url=j.target_url and e.at_time=j.scheduled_at) returning id
 )
 insert into notification_jobs(user_id,schedule_block_id,job_type,scheduled_at,title,body,target_url)
 select owner_id,block_id,kind,at_time,heading,message,url from expected where at_time>now()
 on conflict(user_id,job_type,target_url,scheduled_at) where status <> 'cancelled'
 do update set title=excluded.title,body=excluded.body,schedule_block_id=excluded.schedule_block_id;
end; $$;
revoke all on function refresh_notification_jobs(uuid),expected_notifications(uuid) from public,anon,authenticated;
create function schedule_changed() returns trigger language plpgsql security definer set search_path=public as $$
begin perform refresh_notification_jobs(coalesce(new.user_id,old.user_id));return null;end; $$;
revoke all on function schedule_changed() from public,anon,authenticated;
create trigger block_jobs after insert or update or delete on schedule_blocks for each row execute function schedule_changed();
create trigger rule_jobs after insert or update or delete on recurring_rules for each row execute function schedule_changed();
create trigger setting_jobs after insert or update of active_start_min,active_end_min,notify_before_min,notify_end_checkin,notify_evening_enabled,notify_evening_min on user_settings for each row execute function schedule_changed();

create function claim_notifications(batch_size int default 40) returns setof notification_jobs
language sql security invoker set search_path=public as $$
 with due as (select id from notification_jobs where status='pending' and scheduled_at<=now()
   and (leased_until is null or leased_until<=now()) order by scheduled_at limit least(batch_size,100) for update skip locked)
 update notification_jobs j set leased_until=now()+interval '2 minutes',lease_token=gen_random_uuid()
 from due where j.id=due.id returning j.*
$$;
revoke all on function claim_notifications(int) from public,anon,authenticated;
grant execute on function claim_notifications(int) to service_role;
