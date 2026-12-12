-- 1. 사용자 설정 (1인 1행)
create table user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active_start_min int not null default 480,      -- 08:00
  active_end_min int not null default 1380,       -- 23:00
  notify_before_min int not null default 5,       -- 0(끄기) | 5 | 10
  notify_end_checkin boolean not null default true,
  notify_evening_enabled boolean not null default true,
  notify_evening_min int not null default 1260,   -- 21:00
  timezone text not null default 'Asia/Seoul',
  updated_at timestamptz not null default now()
);

-- 2. 즐겨찾기 (단골 작업 — 8-1, 9-1, 9-3)
create table favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  duration_min int not null check (duration_min > 0),
  color text not null default 'mint',             -- mint | lavender | gold | blue | slate | coral
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- 3. 반복 일정 뼈대 (9-2, 9-4)
create table recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  days_of_week smallint[] not null,               -- 0=일, 1=월, ..., 6=토
  start_min int not null check (start_min >= 0 and start_min < 1440),
  duration_min int not null check (duration_min > 0),
  color text not null default 'blue',
  block_type text not null default 'task' check (block_type in ('task', 'rest')),
  is_active boolean not null default true,        -- 토글 일시 중단
  created_at timestamptz not null default now()
);

-- 4. 주간 할 일 목록 (5, 6 — 할 일 관리 탭)
create table weekly_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,                       -- 해당 주 월요일 날짜
  title text not null,
  priority text not null default 'should' check (priority in ('must', 'should', 'could')),
  estimated_min int not null check (estimated_min > 0),
  completed_min int not null default 0,
  splittable boolean not null default false,
  due_date date,
  color text not null default 'gold',
  rollover_count int not null default 0,          -- 3회 이상 시 쪼개기 넛지 트리거
  status text not null default 'open' check (status in ('open', 'done', 'deferred')),
  created_at timestamptz not null default now()
);

-- 5. 일간/주간 실제 시간표 블록 (1, 4-1, 4-2, 7)
-- 주의: 사전 '고정/유연' 컬럼 없음 (모든 일정 동일 제어)
create table schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  start_min int not null check (start_min >= 0 and start_min < 1440),
  end_min int not null check (end_min > start_min and end_min <= 1440),
  title text not null,
  color text not null default 'gold',
  block_type text not null default 'task' check (block_type in ('task', 'rest')),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'in_progress', 'done', 'excluded')),
  actual_start_at timestamptz,                    -- 집중 타이머 실제 시작 시각
  actual_end_at timestamptz,                      -- [작업 완료] 클릭 실제 시각
  recurring_rule_id uuid references recurring_rules(id) on delete set null,
  is_recurring_override boolean not null default false, -- 반복 일정 중 특정 하루만 예외 수정/제외
  weekly_task_id uuid references weekly_tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_schedule_blocks_user_date on schedule_blocks(user_id, date, start_min);

-- 6. 기기별 Web Push 구독 정보 (PC + 모바일 동시 수신)
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- 7. 동적 푸시 알림 예약 큐 (1분 단위 정밀 발송)
create table notification_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  schedule_block_id uuid references schedule_blocks(id) on delete cascade,
  job_type text not null check (job_type in ('start_soon', 'end_checkin', 'evening_close')),
  scheduled_at timestamptz not null,
  title text not null,
  body text not null,
  target_url text not null default '/today',      -- 알림 탭 시 이동할 경로 (/timer/:id 등)
  status text not null default 'pending' check (status in ('pending', 'sent', 'cancelled')),
  created_at timestamptz not null default now()
);
create index idx_notification_jobs_due on notification_jobs(status, scheduled_at)
  where status = 'pending';

alter table user_settings add column revision bigint not null default 0;
alter table recurring_rules add column starts_on date;
alter table schedule_blocks add column paused_at timestamptz;
alter table schedule_blocks add column paused_ms bigint not null default 0;
alter table user_settings add check(active_start_min between 0 and 1439 and active_end_min between active_start_min+1 and 1440 and notify_evening_min between 0 and 1439 and notify_before_min in (0,5,10));
alter table recurring_rules add check(start_min + duration_min <= 1440 and cardinality(days_of_week)>0 and days_of_week <@ array[0,1,2,3,4,5,6]::smallint[]);
create unique index recurrence_instance on schedule_blocks(user_id,date,recurring_rule_id) where recurring_rule_id is not null;
alter table user_settings enable row level security;
create policy own_rows on user_settings for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table favorites enable row level security;
create policy own_rows on favorites for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table recurring_rules enable row level security;
create policy own_rows on recurring_rules for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table weekly_tasks enable row level security;
create policy own_rows on weekly_tasks for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table schedule_blocks enable row level security;
create policy own_rows on schedule_blocks for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table push_subscriptions enable row level security;
create policy own_read on push_subscriptions for select to authenticated using (auth.uid() = user_id);
alter table notification_jobs enable row level security;
create policy own_read on notification_jobs for select to authenticated using (auth.uid() = user_id);
alter publication supabase_realtime add table user_settings;

create function write_planner(expected bigint, changes jsonb) returns bigint language plpgsql security invoker set search_path=public as $$
declare owner_id uuid := auth.uid(); rev bigint;
begin
 if owner_id is null then raise exception 'Authentication required'; end if;
 insert into user_settings(user_id) values(owner_id) on conflict do nothing;
 select revision into rev from user_settings where user_id=owner_id for update;
 if rev<>expected then raise exception 'Revision conflict' using errcode='40001'; end if;
 delete from schedule_blocks where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'schedule_blocks'));
 delete from weekly_tasks where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'weekly_tasks'));
 delete from recurring_rules where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'recurring_rules'));
 delete from favorites where user_id=owner_id and id in (select value::uuid from jsonb_array_elements_text(changes->'remove'->'favorites'));
 insert into favorites(user_id,id,title,color,duration_min,sort_order) select owner_id,id,title,color,duration_min,sort_order from jsonb_populate_recordset(null::favorites,changes->'put'->'favorites') on conflict(id) do update set title=excluded.title,color=excluded.color,duration_min=excluded.duration_min,sort_order=excluded.sort_order;
 insert into recurring_rules(user_id,id,title,color,days_of_week,start_min,duration_min,block_type,is_active,starts_on) select owner_id,id,title,color,days_of_week,start_min,duration_min,block_type,is_active,starts_on from jsonb_populate_recordset(null::recurring_rules,changes->'put'->'recurring_rules') on conflict(id) do update set title=excluded.title,color=excluded.color,days_of_week=excluded.days_of_week,start_min=excluded.start_min,duration_min=excluded.duration_min,block_type=excluded.block_type,is_active=excluded.is_active,starts_on=excluded.starts_on;
 insert into weekly_tasks(user_id,id,title,color,priority,estimated_min,completed_min,week_start,due_date,rollover_count,splittable,status) select owner_id,id,title,color,priority,estimated_min,completed_min,week_start,due_date,rollover_count,splittable,status from jsonb_populate_recordset(null::weekly_tasks,changes->'put'->'weekly_tasks') on conflict(id) do update set title=excluded.title,color=excluded.color,priority=excluded.priority,estimated_min=excluded.estimated_min,completed_min=excluded.completed_min,week_start=excluded.week_start,due_date=excluded.due_date,rollover_count=excluded.rollover_count,splittable=excluded.splittable,status=excluded.status;
 insert into schedule_blocks(user_id,id,title,color,date,start_min,end_min,block_type,status,actual_start_at,actual_end_at,recurring_rule_id,is_recurring_override,weekly_task_id,paused_at,paused_ms) select owner_id,id,title,color,date,start_min,end_min,block_type,status,actual_start_at,actual_end_at,recurring_rule_id,is_recurring_override,weekly_task_id,paused_at,paused_ms from jsonb_populate_recordset(null::schedule_blocks,changes->'put'->'schedule_blocks') on conflict(id) do update set title=excluded.title,color=excluded.color,date=excluded.date,start_min=excluded.start_min,end_min=excluded.end_min,block_type=excluded.block_type,status=excluded.status,actual_start_at=excluded.actual_start_at,actual_end_at=excluded.actual_end_at,recurring_rule_id=excluded.recurring_rule_id,is_recurring_override=excluded.is_recurring_override,weekly_task_id=excluded.weekly_task_id,paused_at=excluded.paused_at,paused_ms=excluded.paused_ms;
 if changes ? 'settings' then update user_settings set active_start_min=r.active_start_min,active_end_min=r.active_end_min,notify_before_min=r.notify_before_min,notify_end_checkin=r.notify_end_checkin,notify_evening_enabled=r.notify_evening_enabled,notify_evening_min=r.notify_evening_min from jsonb_populate_record(null::user_settings,changes->'settings') r where user_settings.user_id=owner_id; end if;
 update user_settings set revision=rev+1,updated_at=now() where user_id=owner_id; return rev+1; end; $$;
 revoke all on function write_planner(bigint,jsonb) from public,anon; grant execute on function write_planner(bigint,jsonb) to authenticated;

create function read_planner() returns jsonb language sql stable security invoker set search_path=public as $$
select jsonb_build_object('revision',s.revision,'data',jsonb_build_object('version',1,'settings',to_jsonb(s),
'favorites',coalesce((select jsonb_agg(to_jsonb(r)) from favorites r where user_id=auth.uid()),'[]'::jsonb),
'recurring_rules',coalesce((select jsonb_agg(to_jsonb(r)) from recurring_rules r where user_id=auth.uid()),'[]'::jsonb),
'weekly_tasks',coalesce((select jsonb_agg(to_jsonb(r)) from weekly_tasks r where user_id=auth.uid()),'[]'::jsonb),
'schedule_blocks',coalesce((select jsonb_agg(to_jsonb(r)) from schedule_blocks r where user_id=auth.uid()),'[]'::jsonb))) from user_settings s where user_id=auth.uid(); $$;
revoke all on function read_planner() from public,anon; grant execute on function read_planner() to authenticated;
grant select,insert,update,delete on user_settings,favorites,recurring_rules,weekly_tasks,schedule_blocks to authenticated;
grant select on notification_jobs,push_subscriptions to authenticated;
grant select,insert,update,delete on notification_jobs,push_subscriptions to service_role;
