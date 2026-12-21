create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 80),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500),
  timezone text check (timezone is null or char_length(timezone) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id) values(new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  type text not null check (type in ('Walking','Running','Cycling','Strength','Yoga','Swimming','Other')),
  duration integer not null check (duration between 1 and 1440),
  energy integer not null check (energy between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.goals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  goal_minutes integer not null check (goal_minutes between 1 and 10080),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plans jsonb not null default '[]'::jsonb,
  challenge integer check (challenge is null or challenge between 1 and 7),
  reminder boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  title text not null default '' check (char_length(title) <= 120),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  client_message_id text not null check (char_length(client_message_id) between 1 and 128),
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  unique (conversation_id, sender_id, client_message_id)
);

create index if not exists activities_user_date_idx on public.activities(user_id, date desc, created_at desc);
create index if not exists conversation_members_user_idx on public.conversation_members(user_id, conversation_id);
create index if not exists messages_conversation_created_idx on public.messages(conversation_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.activities enable row level security;
alter table public.goals enable row level security;
alter table public.preferences enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

create or replace function public.is_conversation_member(p_conversation_id uuid,p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id=p_conversation_id and user_id=p_user_id
  );
$$;

revoke all on function public.is_conversation_member(uuid,uuid) from public;
grant execute on function public.is_conversation_member(uuid,uuid) to authenticated;

create or replace function public.is_conversation_admin(p_conversation_id uuid,p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id=p_conversation_id and user_id=p_user_id and role in ('owner','admin')
  );
$$;

revoke all on function public.is_conversation_admin(uuid,uuid) from public;
grant execute on function public.is_conversation_admin(uuid,uuid) to authenticated;

drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "activities_select_own" on public.activities;
drop policy if exists "activities_select_own" on public.activities;
create policy "activities_select_own" on public.activities for select using (auth.uid() = user_id);
drop policy if exists "activities_insert_own" on public.activities;
drop policy if exists "activities_insert_own" on public.activities;
create policy "activities_insert_own" on public.activities for insert with check (auth.uid() = user_id);
drop policy if exists "activities_update_own" on public.activities;
drop policy if exists "activities_update_own" on public.activities;
create policy "activities_update_own" on public.activities for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "activities_delete_own" on public.activities;
drop policy if exists "activities_delete_own" on public.activities;
create policy "activities_delete_own" on public.activities for delete using (auth.uid() = user_id);

drop policy if exists "goals_select_own" on public.goals;
drop policy if exists "goals_select_own" on public.goals;
create policy "goals_select_own" on public.goals for select using (auth.uid() = user_id);
drop policy if exists "goals_insert_own" on public.goals;
drop policy if exists "goals_insert_own" on public.goals;
create policy "goals_insert_own" on public.goals for insert with check (auth.uid() = user_id);
drop policy if exists "goals_update_own" on public.goals;
drop policy if exists "goals_update_own" on public.goals;
create policy "goals_update_own" on public.goals for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "goals_delete_own" on public.goals;
drop policy if exists "goals_delete_own" on public.goals;
create policy "goals_delete_own" on public.goals for delete using (auth.uid() = user_id);

drop policy if exists "preferences_select_own" on public.preferences;
drop policy if exists "preferences_select_own" on public.preferences;
create policy "preferences_select_own" on public.preferences for select using (auth.uid() = user_id);
drop policy if exists "preferences_insert_own" on public.preferences;
drop policy if exists "preferences_insert_own" on public.preferences;
create policy "preferences_insert_own" on public.preferences for insert with check (auth.uid() = user_id);
drop policy if exists "preferences_update_own" on public.preferences;
drop policy if exists "preferences_update_own" on public.preferences;
create policy "preferences_update_own" on public.preferences for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "preferences_delete_own" on public.preferences;
drop policy if exists "preferences_delete_own" on public.preferences;
create policy "preferences_delete_own" on public.preferences for delete using (auth.uid() = user_id);

drop policy if exists "conversations_select_member" on public.conversations;
drop policy if exists "conversations_select_member" on public.conversations;
create policy "conversations_select_member" on public.conversations for select using (
  public.is_conversation_member(conversations.id, auth.uid())
);
drop policy if exists "conversations_update_admin" on public.conversations;
drop policy if exists "conversations_update_admin" on public.conversations;
create policy "conversations_update_admin" on public.conversations for update using (
  public.is_conversation_admin(conversations.id, auth.uid())
) with check (
  public.is_conversation_admin(conversations.id, auth.uid())
);

drop policy if exists "conversation_members_select_member" on public.conversation_members;
drop policy if exists "conversation_members_select_member" on public.conversation_members;
create policy "conversation_members_select_member" on public.conversation_members for select using (
  public.is_conversation_member(conversation_members.conversation_id, auth.uid())
);

drop policy if exists "messages_select_member" on public.messages;
drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member" on public.messages for select using (
  public.is_conversation_member(messages.conversation_id, auth.uid())
);
drop policy if exists "messages_insert_member" on public.messages;
drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member" on public.messages for insert with check (
  auth.uid() = sender_id and public.is_conversation_member(messages.conversation_id, auth.uid())
);
drop policy if exists "messages_delete_sender" on public.messages;
drop policy if exists "messages_delete_sender" on public.messages;
create policy "messages_delete_sender" on public.messages for delete using (auth.uid() = sender_id);

create or replace function public.create_conversation(p_member_ids uuid[], p_title text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := gen_random_uuid();
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'authentication required'; end if;
  if p_member_ids is null or array_length(p_member_ids, 1) > 20 then raise exception 'invalid member list'; end if;
  if p_title is null or char_length(p_title) > 120 then raise exception 'invalid title'; end if;
  insert into public.conversations(id,title,created_by) values(v_id,coalesce(p_title,''),v_user);
  insert into public.conversation_members(conversation_id,user_id,role)
    values(v_id,v_user,'owner');
  insert into public.conversation_members(conversation_id,user_id,role)
    select v_id, member_id, 'member'
    from unnest(p_member_ids) member_id
    where member_id <> v_user
    on conflict do nothing;
  return v_id;
end;
$$;

create or replace function public.add_conversation_member(p_conversation_id uuid,p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id=p_conversation_id and user_id=auth.uid() and role in ('owner','admin')
  ) then raise exception 'not authorized'; end if;
  insert into public.conversation_members(conversation_id,user_id,role)
    values(p_conversation_id,p_user_id,'member')
    on conflict do nothing;
end;
$$;

create or replace function public.remove_conversation_member(p_conversation_id uuid,p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if p_user_id = auth.uid() then
    delete from public.conversation_members where conversation_id=p_conversation_id and user_id=auth.uid();
    return;
  end if;
  if not exists (
    select 1 from public.conversation_members
    where conversation_id=p_conversation_id and user_id=auth.uid() and role in ('owner','admin')
  ) then raise exception 'not authorized'; end if;
  delete from public.conversation_members where conversation_id=p_conversation_id and user_id=p_user_id;
end;
$$;

create or replace function public.list_conversations(p_limit integer default 25,p_offset integer default 0)
returns table(id uuid,title text,created_at timestamptz,updated_at timestamptz,role text)
language sql
security invoker
stable
as $$
  select c.id,c.title,c.created_at,c.updated_at,m.role
  from public.conversations c
  join public.conversation_members m on m.conversation_id=c.id
  where m.user_id=auth.uid()
  order by c.updated_at desc
  limit greatest(1,least(coalesce(p_limit,25),100))
  offset greatest(0,coalesce(p_offset,0));
$$;

create or replace function public.list_messages(p_conversation_id uuid,p_limit integer default 25,p_offset integer default 0)
returns table(id uuid,conversation_id uuid,sender_id uuid,client_message_id text,body text,created_at timestamptz)
language sql
security invoker
stable
as $$
  select m.id,m.conversation_id,m.sender_id,m.client_message_id,m.body,m.created_at
  from public.messages m
  where m.conversation_id=p_conversation_id
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id=p_conversation_id and cm.user_id=auth.uid()
    )
  order by m.created_at desc
  limit greatest(1,least(coalesce(p_limit,25),100))
  offset greatest(0,coalesce(p_offset,0));
$$;

revoke all on function public.create_conversation(uuid[],text) from public;
revoke all on function public.add_conversation_member(uuid,uuid) from public;
revoke all on function public.remove_conversation_member(uuid,uuid) from public;
grant execute on function public.create_conversation(uuid[],text) to authenticated;
grant execute on function public.add_conversation_member(uuid,uuid) to authenticated;
grant execute on function public.remove_conversation_member(uuid,uuid) to authenticated;
grant execute on function public.list_conversations(integer,integer) to authenticated;
grant execute on function public.list_messages(uuid,integer,integer) to authenticated;
