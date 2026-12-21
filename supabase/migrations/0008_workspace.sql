-- Untimed tasks, per-day recurrence exceptions and timer metadata.
alter table public.weekly_tasks add column details jsonb check (jsonb_typeof(details)='object');
alter table public.schedule_blocks add column capture jsonb check (jsonb_typeof(capture)='object');
alter table public.weekly_tasks drop constraint weekly_tasks_estimated_min_check;
alter table public.weekly_tasks add check(estimated_min>0 or (estimated_min=0 and details is not null and activity_goal is null));
alter table public.user_settings drop constraint user_settings_progress_interval_check;
alter table public.user_settings alter column progress_interval set default 'once';
alter table public.user_settings add check(progress_interval in ('once','off','random','5','10','20'));
alter table public.notification_jobs drop constraint notification_jobs_job_type_check;
alter table public.notification_jobs add check(job_type in ('start_soon','end_checkin','evening_close','progress_once'));
create or replace function public.write_planner(expected bigint, changes jsonb) returns bigint language plpgsql security invoker set search_path=public as $$
declare owner_id uuid := auth.uid(); rev bigint;
begin
 if (changes->>'format') is distinct from '2' then raise exception 'Refresh HaruFlow'; end if;
 if owner_id is null then raise exception 'Authentication required'; end if;
 insert into user_settings(user_id) values(owner_id) on conflict do nothing;
 select revision into rev from user_settings where user_id=owner_id for update;
 if rev<>expected then raise exception 'Revision conflict' using errcode='40001'; end if;
 delete from schedule_blocks where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'schedule_blocks'));
 delete from weekly_tasks where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'weekly_tasks'));
 delete from recurring_rules where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'recurring_rules'));
 delete from favorites where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'favorites'));
 insert into favorites(user_id,id,title,color,duration_min,sort_order,block_type) select owner_id,id,title,color,duration_min,sort_order,block_type from jsonb_populate_recordset(null::favorites,changes->'put'->'favorites') on conflict(id) do update set title=excluded.title,color=excluded.color,duration_min=excluded.duration_min,sort_order=excluded.sort_order,block_type=excluded.block_type;
 insert into recurring_rules(user_id,id,title,color,days_of_week,start_min,duration_min,block_type,is_active,starts_on) select owner_id,id,title,color,days_of_week,start_min,duration_min,block_type,is_active,starts_on from jsonb_populate_recordset(null::recurring_rules,changes->'put'->'recurring_rules') on conflict(id) do update set title=excluded.title,color=excluded.color,days_of_week=excluded.days_of_week,start_min=excluded.start_min,duration_min=excluded.duration_min,block_type=excluded.block_type,is_active=excluded.is_active,starts_on=excluded.starts_on;
 insert into weekly_tasks(user_id,id,title,color,priority,estimated_min,completed_min,week_start,due_date,rollover_count,splittable,status,activity_goal,details) select owner_id,id,title,color,priority,estimated_min,completed_min,week_start,due_date,rollover_count,splittable,status,activity_goal,details from jsonb_populate_recordset(null::weekly_tasks,changes->'put'->'weekly_tasks') on conflict(id) do update set title=excluded.title,color=excluded.color,priority=excluded.priority,estimated_min=excluded.estimated_min,completed_min=excluded.completed_min,week_start=excluded.week_start,due_date=excluded.due_date,rollover_count=excluded.rollover_count,splittable=excluded.splittable,status=excluded.status,activity_goal=excluded.activity_goal, details=excluded.details;
 insert into schedule_blocks(user_id,id,title,color,date,start_min,end_min,block_type,status,actual_start_at,actual_end_at,recurring_rule_id,is_recurring_override,weekly_task_id,paused_at,paused_ms,check_ins,capture) select owner_id,id,title,color,date,start_min,end_min,block_type,status,actual_start_at,actual_end_at,recurring_rule_id,is_recurring_override,weekly_task_id,paused_at,paused_ms,check_ins,capture from jsonb_populate_recordset(null::schedule_blocks,changes->'put'->'schedule_blocks') on conflict(id) do update set title=excluded.title,color=excluded.color,date=excluded.date,start_min=excluded.start_min,end_min=excluded.end_min,block_type=excluded.block_type,status=excluded.status,actual_start_at=excluded.actual_start_at,actual_end_at=excluded.actual_end_at,recurring_rule_id=excluded.recurring_rule_id,is_recurring_override=excluded.is_recurring_override,weekly_task_id=excluded.weekly_task_id,paused_at=excluded.paused_at,paused_ms=excluded.paused_ms,check_ins=excluded.check_ins, capture=excluded.capture;
 if changes ? 'settings' then update user_settings set progress_interval=coalesce(r.progress_interval,user_settings.progress_interval),active_start_min=r.active_start_min,active_end_min=r.active_end_min,notify_before_min=r.notify_before_min,notify_end_checkin=r.notify_end_checkin,notify_evening_enabled=r.notify_evening_enabled,notify_evening_min=r.notify_evening_min from jsonb_populate_record(null::user_settings,changes->'settings') r where user_settings.user_id=owner_id; end if;
 update user_settings set revision=rev+1,updated_at=now() where user_id=owner_id; return rev+1; end; $$;
 revoke all on function write_planner(bigint,jsonb) from public,anon; grant execute on function write_planner(bigint,jsonb) to authenticated;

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
    and coalesce(b.capture->>'stopwatch','false')<>'true' and b.date >= (now() at time zone 'Asia/Seoul')::date
   union all
   select recurrence_uuid(r.id,d.day),null,d.day,r.title,r.start_min,r.start_min+r.duration_min,'scheduled',interval '0'
   from recurring_rules r cross join days d where r.user_id=owner_id and r.is_active
    and (r.starts_on is null or r.starts_on<=d.day) and extract(dow from d.day)::int=any(r.days_of_week)
    and not exists(select 1 from schedule_blocks b where b.user_id=owner_id and b.date=d.day and b.recurring_rule_id=r.id)
   union all
   select recurrence_uuid(t.id,d.day),null,d.day,t.title,(t.details->>'at')::int,
    (t.details->>'at')::int+t.estimated_min,'scheduled',interval '0'
   from weekly_tasks t cross join days d
   where t.user_id=owner_id and t.status='open' and t.activity_goal is null
    and t.details->>'at' is not null and t.estimated_min>0
    and coalesce(t.details->>'trashed','false')<>'true'
    and (t.details->>'planned')::date<=d.day
    and (t.details->>'until' is null or (t.details->>'until')::date>d.day)
    and t.details->'exceptions'->(d.day::text) is null
    and case t.details->>'repeat'
      when '' then (t.details->>'planned')::date=d.day
      when 'month' then extract(day from (t.details->>'planned')::date)=extract(day from d.day)
      when 'last' then extract(day from d.day+1)=1
      else position(extract(dow from d.day)::int::text in t.details->>'repeat')>0 end
    and not exists(select 1 from schedule_blocks b where b.user_id=owner_id and b.weekly_task_id=t.id and b.capture->>'occurrence'=d.day::text)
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
 union all
 select b.id,'progress_once',b.actual_start_at+make_interval(secs=>b.paused_ms/1000.0+
  case when b.capture->>'stopwatch'='true' then 1200 else 30*(b.end_min-b.start_min) end),
  b.title,'지금도 이 일 하고 있나요?', '/timer/'||b.id
 from schedule_blocks b cross join prefs s where b.user_id=owner_id
 and b.block_type='task' and b.status='in_progress' and b.paused_at is null
 and s.progress_interval='once' and coalesce(jsonb_array_length(b.check_ins),0)=0
 and (b.capture->>'stopwatch'='true' or b.end_min-b.start_min>=10)
 and b.actual_start_at is not null
$$;

revoke all on function public.expected_notifications(uuid) from public,anon,authenticated;
create trigger task_jobs after insert or update or delete on public.weekly_tasks for each row execute function public.schedule_changed();
create trigger interval_jobs after update of progress_interval on public.user_settings for each row execute function public.schedule_changed();
select public.refresh_notification_jobs(user_id) from public.user_settings;
