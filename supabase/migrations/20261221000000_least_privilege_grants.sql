-- FITSTREAK least-privilege table and RPC grants.
-- RLS policies remain the row-level authorization boundary; these grants only
-- remove privileges that FITSTREAK does not need and make authenticated access
-- deterministic instead of relying on project default privileges.

create or replace function public.is_conversation_member(p_conversation_id uuid,p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select p_user_id = auth.uid()
    and exists (
      select 1 from public.conversation_members
      where conversation_id=p_conversation_id and user_id=p_user_id
    );
$$;

create or replace function public.is_conversation_admin(p_conversation_id uuid,p_user_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select p_user_id = auth.uid()
    and exists (
      select 1 from public.conversation_members
      where conversation_id=p_conversation_id and user_id=p_user_id and role in ('owner','admin')
    );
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
  if exists (
    select 1 from public.conversation_members
    where conversation_id=p_conversation_id and user_id=p_user_id and role='owner'
  ) then raise exception 'not authorized'; end if;
  delete from public.conversation_members where conversation_id=p_conversation_id and user_id=p_user_id;
end;
$$;

revoke all on table
  public.profiles,
  public.activities,
  public.goals,
  public.preferences,
  public.conversations,
  public.conversation_members,
  public.messages
from public, anon, authenticated;

grant usage on schema public to authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.activities to authenticated;
grant select, insert, update, delete on table public.goals to authenticated;
grant select, insert, update, delete on table public.preferences to authenticated;
grant select, update on table public.conversations to authenticated;
grant select on table public.conversation_members to authenticated;
grant select, insert, delete on table public.messages to authenticated;

revoke all on function public.is_conversation_member(uuid, uuid) from public, anon;
revoke all on function public.is_conversation_admin(uuid, uuid) from public, anon;
revoke all on function public.create_conversation(uuid[], text) from public, anon;
revoke all on function public.add_conversation_member(uuid, uuid) from public, anon;
revoke all on function public.remove_conversation_member(uuid, uuid) from public, anon;
revoke all on function public.list_conversations(integer, integer) from public, anon;
revoke all on function public.list_messages(uuid, integer, integer) from public, anon;

grant execute on function public.is_conversation_member(uuid, uuid) to authenticated;
grant execute on function public.is_conversation_admin(uuid, uuid) to authenticated;
grant execute on function public.create_conversation(uuid[], text) to authenticated;
grant execute on function public.add_conversation_member(uuid, uuid) to authenticated;
grant execute on function public.remove_conversation_member(uuid, uuid) to authenticated;
grant execute on function public.list_conversations(integer, integer) to authenticated;
grant execute on function public.list_messages(uuid, integer, integer) to authenticated;
