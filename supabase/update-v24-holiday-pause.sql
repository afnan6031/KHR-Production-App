-- ============================================================
-- v24: CHUTTI (holiday) + CHANNEL PAUSE
--
-- Chutti : channel ka manager (ya owner) kisi din ki chutti mark kare -> us din us channel ka koi task nahi banta,
--          pehle se bane pending tasks hat jate hain (na complete, na expire, na score kam). Complete ho chuke tasks rehte hain.
-- Pause  : sirf owner. Channel card team ko dikhta rehta hai, lekin koi naya task nahi banta aur pending tasks hat jate hain.
--          Dobara chalane par aaj se kaam shuru (pause ke dinon ka kaam wapas nahi banta).
--
-- Supabase > SQL Editor mein ye poori file ek baar Run karein (dobara chalana safe hai).
-- ============================================================

alter table public.channels add column if not exists paused    boolean not null default false;
alter table public.channels add column if not exists paused_at timestamptz;
alter table public.channels add column if not exists resumed_on date;

create table if not exists public.channel_holidays (
  channel_id uuid not null references public.channels(id) on delete cascade,
  day        date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (channel_id, day)
);
alter table public.channel_holidays enable row level security;
drop policy if exists holidays_select on public.channel_holidays;
create policy holidays_select on public.channel_holidays for select to authenticated using (public.is_approved());
-- likhna / hatana sirf neeche ke functions se (koi insert / delete policy nahi)

create index if not exists channel_holidays_day_idx on public.channel_holidays(day);

do $$
begin
  begin
    alter publication supabase_realtime add table public.channel_holidays;
  exception when others then null;
  end;
end $$;

create or replace function public.ch_paused(ch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select paused from public.channels where id = ch), false)
$$;

-- chutti: owner, ya us channel ka Manager role wala member
create or replace function public.can_mark_holiday(ch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or (
    public.is_approved() and exists (
      select 1 from public.channel_members m where m.channel_id = ch and m.user_id = auth.uid() and 'Manager' = any(m.roles)
    )
  )
$$;
grant execute on function public.can_mark_holiday(uuid) to authenticated;
grant execute on function public.ch_paused(uuid) to authenticated;

-- ---------- task banane ka tareeqa (pause / chutti ka khayal) ----------
create or replace function public.ensure_tasks_for(d date) returns void
language plpgsql security definer set search_path = public as $$
declare tz text := public.app_tz();
begin
  insert into public.tasks (channel_id, user_id, role, day, for_day, start_at, due_at)
  select c.id, m.user_id, r.role, d, d + b.n, w.start_at, w.due_at
  from public.channels c
  join public.channel_members m on m.channel_id = c.id
  join public.profiles p on p.id = m.user_id and (p.status = 'approved' or p.is_owner)
  cross join lateral unnest(m.roles) as r(role)
  cross join lateral (select public.role_before(c.role_times, r.role) as n) b
  cross join lateral public.role_window(c.role_times, c.time_from, c.time_to, r.role, d) w
  where r.role <> 'Facebook Manager'   -- Facebook Manager ka task baqi sab ke mukammal hone par khud banta hai
    and not c.paused                                                   -- v24: pause channel mein koi task nahi
    and (c.resumed_on is null or d >= c.resumed_on)                    -- v24: pause ke dinon ka kaam wapas nahi banta
    and not exists (select 1 from public.channel_holidays h where h.channel_id = c.id and h.day = d)   -- v24: chutti
    and (c.schedule_type = 'daily' or extract(dow from d + b.n)::smallint = any(c.work_days))
    and d >= (c.created_at at time zone tz)::date
    and d >= (m.added_at at time zone tz)::date
  on conflict (channel_id, user_id, role, day) where kind = 'daily' do nothing;

  if d = public.app_today() then
    -- v24: pause / chutti wale channels ke pending (daily) tasks hata do
    delete from public.tasks t
     where t.day = d and t.kind = 'daily' and t.status = 'pending'
       and (public.ch_paused(t.channel_id) or exists (select 1 from public.channel_holidays h where h.channel_id = t.channel_id and h.day = d));
    delete from public.tasks t
    where t.day = d and t.kind = 'daily' and t.status = 'pending' and t.role <> 'Facebook Manager' and not exists (
      select 1 from public.channels c
      join public.channel_members m on m.channel_id = c.id and m.user_id = t.user_id
      join public.profiles p on p.id = m.user_id and (p.status = 'approved' or p.is_owner)
      where c.id = t.channel_id and t.role = any(m.roles)
        and (c.schedule_type = 'daily' or extract(dow from d + public.role_before(c.role_times, t.role))::smallint = any(c.work_days))
    );
    update public.tasks t
       set start_at = (public.role_window(c.role_times, c.time_from, c.time_to, t.role, d)).start_at,
           due_at   = (public.role_window(c.role_times, c.time_from, c.time_to, t.role, d)).due_at + make_interval(mins => t.extended_minutes),
           for_day  = d + public.role_before(c.role_times, t.role)
      from public.channels c
     where c.id = t.channel_id and t.day = d and t.kind = 'daily' and t.status = 'pending' and t.role <> 'Facebook Manager';
  end if;
end $$;

-- ---------- Facebook Manager ka 24 ghante wala task ----------
create or replace function public.khr_fb_after_done() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_day date := coalesce(new.for_day, new.day); v_vid uuid; r record; v_name text; v_title text;
begin
  if new.status <> 'done' or old.status = 'done' or new.kind <> 'daily' or new.role = 'Facebook Manager' then return null; end if;
  -- v24: pause channel / chutti ke din Facebook ka task nahi banta
  if public.ch_paused(new.channel_id) or exists (select 1 from public.channel_holidays h where h.channel_id = new.channel_id and h.day in (v_day, new.day)) then return null; end if;
  if not exists (select 1 from public.channel_members where channel_id = new.channel_id and 'Facebook Manager' = any(roles)) then return null; end if;
  if exists (
    select 1 from public.tasks
    where channel_id = new.channel_id and kind = 'daily' and role <> 'Facebook Manager'
      and coalesce(for_day, day) = v_day and status <> 'done'
  ) then return null; end if;
  select video_id into v_vid from public.tasks
   where channel_id = new.channel_id and coalesce(for_day, day) = v_day and video_id is not null
   order by (role = 'Publisher') desc, (role = 'Editor') desc, completed_at desc nulls last limit 1;
  if v_vid is null then
    select id into v_vid from public.videos where channel_id = new.channel_id and day = v_day order by (video_url <> '') desc, created_at desc limit 1;
  end if;
  select name into v_name from public.channels where id = new.channel_id;
  select title into v_title from public.videos where id = v_vid;
  for r in
    select m.user_id from public.channel_members m
    join public.profiles p on p.id = m.user_id and (p.status = 'approved' or p.is_owner)
    where m.channel_id = new.channel_id and 'Facebook Manager' = any(m.roles)
  loop
    insert into public.tasks (channel_id, user_id, role, day, for_day, start_at, due_at, video_id, push_sent)
    values (new.channel_id, r.user_id, 'Facebook Manager', v_day, v_day, now(), now() + interval '24 hours', v_vid, 1)
    on conflict (channel_id, user_id, role, day) where kind = 'daily' do nothing;
    if found then
      perform public.khr_notify(array[r.user_id], null, '📘 Facebook ke liye video tayyar',
        coalesce(v_name, 'Channel') || coalesce(' · ' || nullif(v_title, ''), '') || ' — 24 ghante mein Facebook par upload kar ke link lagayein',
        jsonb_build_object('type', 'deadline', 'channel', new.channel_id));
    end if;
  end loop;
  return null;
end $$;

-- ---------- deadline ki notifications (pause channel ki nahi) ----------
create or replace function public.khr_deadline_tick() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    update public.tasks t set push_sent = push_sent | 1
    where status = 'pending' and not public.ch_paused(t.channel_id) and (push_sent & 1) = 0 and start_at is not null
      and start_at <= now() and start_at > now() - interval '15 minutes' and due_at > now()
    returning t.id, t.user_id, t.channel_id, t.role, t.due_at
  loop
    perform public.khr_notify(array[r.user_id], null, '▶ Kaam ka waqt shuru',
      coalesce((select name from public.channels where id = r.channel_id), 'Channel') || ' · ' || r.role || ' · deadline ' || to_char(r.due_at at time zone public.app_tz(), 'HH12:MI AM'),
      jsonb_build_object('type', 'deadline', 'channel', r.channel_id));
  end loop;
  for r in
    update public.tasks t set push_sent = push_sent | 2
    where status = 'pending' and not public.ch_paused(t.channel_id) and (push_sent & 2) = 0
      and due_at - interval '10 minutes' <= now() and due_at - interval '10 minutes' > now() - interval '15 minutes' and due_at > now()
    returning t.id, t.user_id, t.channel_id, t.role, t.due_at
  loop
    perform public.khr_notify(array[r.user_id], null, '⏰ 10 minute baqi',
      coalesce((select name from public.channels where id = r.channel_id), 'Channel') || ' · ' || r.role || ' ki deadline ' || to_char(r.due_at at time zone public.app_tz(), 'HH12:MI AM') || ' par khatam',
      jsonb_build_object('type', 'deadline', 'channel', r.channel_id));
  end loop;
  for r in
    update public.tasks t set push_sent = push_sent | 4
    where status = 'pending' and not public.ch_paused(t.channel_id) and (push_sent & 4) = 0
      and due_at <= now() and due_at > now() - interval '15 minutes'
    returning t.id, t.user_id, t.channel_id, t.role
  loop
    perform public.khr_notify(array[r.user_id], null, '⛔ Deadline khatam',
      coalesce((select name from public.channels where id = r.channel_id), 'Channel') || ' · ' || r.role || ' — 24 ghante ki extra deadline shuru (is mein complete = 0 point, na kiya to −5)',
      jsonb_build_object('type', 'deadline', 'channel', r.channel_id));
  end loop;
  for r in
    update public.tasks t set push_sent = push_sent | 8
    where status = 'pending' and not public.ch_paused(t.channel_id) and (push_sent & 8) = 0
      and due_at + interval '24 hours' <= now() and due_at + interval '24 hours' > now() - interval '15 minutes'
    returning t.id, t.user_id, t.channel_id, t.role
  loop
    perform public.khr_notify(array[r.user_id], null, '✕ Extra deadline bhi khatam',
      coalesce((select name from public.channels where id = r.channel_id), 'Channel') || ' · ' || r.role || ' — task reh gaya (−5 point)',
      jsonb_build_object('type', 'deadline', 'channel', r.channel_id));
  end loop;
  if exists (select 1 from public.push_outbox where sent_at is null and created_at < now() - interval '1 minute') then
    perform public.khr_push_kick();
  end if;
  delete from public.push_outbox where created_at < now() - interval '3 days';
end $$;
revoke execute on function public.khr_deadline_tick() from public, anon, authenticated;

create or replace function public.set_channel_holiday(p_channel uuid, p_day date, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare today date := public.app_today(); v_name text; n int := 0;
begin
  if not public.can_mark_holiday(p_channel) then raise exception 'Chutti sirf channel ka Manager ya owner mark kar sakta hai.'; end if;
  if p_day is null or p_day < today - 60 or p_day > today + 60 then raise exception 'Chutti 60 din pehle se 60 din baad tak ki ho sakti hai.'; end if;
  select name into v_name from public.channels where id = p_channel;
  if v_name is null then raise exception 'Channel nahi mila.'; end if;
  if p_on then
    insert into public.channel_holidays (channel_id, day, created_by) values (p_channel, p_day, auth.uid()) on conflict do nothing;
    -- us din ke pending daily tasks hata do: na complete, na expire, na score
    delete from public.tasks where channel_id = p_channel and day = p_day and kind = 'daily' and status = 'pending';
    get diagnostics n = row_count;
    perform public.khr_notify(public.khr_channel_people(p_channel), auth.uid(), '🏖 Chutti',
      v_name || ' · ' || to_char(p_day, 'DD Mon') || ' ko chutti hai — us din koi kaam nahi', jsonb_build_object('type', 'holiday', 'channel', p_channel));
  else
    if p_day < today then raise exception 'Guzre hue din ki chutti hatai nahi ja sakti.'; end if;
    delete from public.channel_holidays where channel_id = p_channel and day = p_day;
    if p_day = today then perform public.ensure_tasks_for(p_day); end if;
    perform public.khr_notify(public.khr_channel_people(p_channel), auth.uid(), '▶ Chutti khatam',
      v_name || ' · ' || to_char(p_day, 'DD Mon') || ' ki chutti hata di gayi', jsonb_build_object('type', 'holiday', 'channel', p_channel));
  end if;
end $$;
grant execute on function public.set_channel_holiday(uuid, date, boolean) to authenticated;

create or replace function public.set_channel_paused(p_channel uuid, p_paused boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.is_owner() then raise exception 'Channel pause sirf owner kar sakta hai.'; end if;
  select name into v_name from public.channels where id = p_channel;
  if v_name is null then raise exception 'Channel nahi mila.'; end if;
  if p_paused then
    update public.channels set paused = true, paused_at = now() where id = p_channel;
    -- jin tasks ki deadline (24 ghante extra samet) abhi khatam nahi hui wo hata do; purane expire hue tasks ka record rehta hai
    delete from public.tasks
     where channel_id = p_channel and kind = 'daily' and status = 'pending' and due_at + interval '24 hours' > now();
    perform public.khr_notify(public.khr_channel_people(p_channel), auth.uid(), '⏸ Channel pause',
      v_name || ' abhi pause hai — jab tak chalu na ho koi kaam nahi', jsonb_build_object('type', 'pause', 'channel', p_channel));
  else
    update public.channels set paused = false, resumed_on = public.app_today() where id = p_channel;
    perform public.ensure_tasks_for(public.app_today());
    perform public.khr_notify(public.khr_channel_people(p_channel), auth.uid(), '▶ Channel chalu',
      v_name || ' dobara chalu ho gaya', jsonb_build_object('type', 'pause', 'channel', p_channel));
  end if;
end $$;
grant execute on function public.set_channel_paused(uuid, boolean) to authenticated;


-- ab tak ke pending tasks mein se pause / chutti wale hata do
delete from public.tasks t
 where t.kind = 'daily' and t.status = 'pending'
   and (public.ch_paused(t.channel_id) or exists (select 1 from public.channel_holidays h where h.channel_id = t.channel_id and h.day = t.day));

-- ---------- channel ke message: image / video / audio / file ka push saaf dikhe (link na dikhe) ----------
create or replace function public.khr_ev_card_msg() returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text; v_txt text;
begin
  select name into v_name from public.channels where id = new.channel_id;
  v_txt := btrim(regexp_replace(regexp_replace(new.body, '(^|\n)(🎬|🎵|📎|🖼)[^\n]*\nhttps?://[^\n]+', '', 'g'), 'https?://[^[:space:]]+', '', 'g'));
  if v_txt = '' then
    v_txt := case
      when new.body like '%🖼%' then '🖼 Image bheji'
      when new.body like '%🎬%' then '🎬 Video bheji'
      when new.body like '%🎵%' then '🎵 Audio bheji'
      when new.body like '%📎%' then '📎 File bheji'
      else new.body end;
  end if;
  perform public.khr_notify(public.khr_channel_people(new.channel_id), new.user_id,
    '💬 ' || coalesce(v_name, 'Channel') || ' · ' || public.khr_name(new.user_id), v_txt,
    jsonb_build_object('type', 'chat', 'channel', new.channel_id));
  return null;
end $$;
