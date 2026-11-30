alter table public.content_items add column if not exists deleted_at timestamptz;
drop policy if exists content_not_deleted on public.content_items;
create policy content_not_deleted on public.content_items as restrictive for select to authenticated using (deleted_at is null);

create table private.trashed_task_states (
  task_id uuid primary key references public.tasks(id) on delete cascade,
  content_id uuid not null references public.content_items(id) on delete cascade,
  previous_status public.task_status not null
);
create index on private.trashed_task_states(content_id);
revoke all on private.trashed_task_states from public, authenticated, anon;

create or replace function public.delete_client_post(p_ws uuid,p_client uuid,p_post uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_perm(p_ws,'contents.delete');
  if not private.can_access_client(p_ws,p_client) then perform private.fail('permission_denied','client'); end if;
  update public.content_items set deleted_at=now(), archived_at=now()
    where workspace_id=p_ws and client_id=p_client and id=p_post and deleted_at is null;
  if not found then perform private.fail('not_found','content'); end if;
  delete from public.approval_batch_items where workspace_id=p_ws and content_id=p_post;
  perform private.allow_state_change();
  insert into private.trashed_task_states(task_id, content_id, previous_status)
    select id, content_id, status from public.tasks
    where workspace_id=p_ws and content_id=p_post and status not in ('done','cancelled') order by id for update;
  update public.tasks t set status='cancelled' from private.trashed_task_states s
    where s.content_id=p_post and t.id=s.task_id;
  perform private.audit(p_ws,'content.deleted','content',p_post);
end $$;
revoke all on function public.delete_client_post(uuid,uuid,uuid) from public,anon;
grant execute on function public.delete_client_post(uuid,uuid,uuid) to authenticated;


create function public.list_trashed_posts(p_ws uuid, p_client uuid, p_offset integer)
returns table (id uuid, code integer, title text, client_name text, format_name text, deleted_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_perm(p_ws,'contents.delete');
  return query select c.id, c.code::integer, c.title, cl.name, f.name, c.deleted_at
    from public.content_items c join public.clients cl on cl.id=c.client_id
    join public.content_formats f on f.id=c.format_id
    where c.workspace_id=p_ws and c.deleted_at is not null and (p_client is null or c.client_id=p_client)
      and private.can_access_client(p_ws,c.client_id)
    order by c.deleted_at desc, c.id limit 31 offset greatest(0,p_offset);
end $$;

create function public.restore_trashed_post(p_ws uuid, p_post uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.require_perm(p_ws,'contents.delete');
  update public.content_items set deleted_at=null, archived_at=null
    where id=p_post and workspace_id=p_ws and deleted_at is not null and private.can_access_client(p_ws,client_id);
  if not found then perform private.fail('not_found','content'); end if;
  perform private.allow_state_change();
  update public.tasks t set status=s.previous_status from private.trashed_task_states s
    where s.content_id=p_post and t.id=s.task_id and t.status='cancelled';
  delete from private.trashed_task_states where content_id=p_post;
  perform private.audit(p_ws,'content.restored','content',p_post);
end $$;
revoke all on function public.restore_trashed_post(uuid,uuid),public.list_trashed_posts(uuid,uuid,integer) from public,anon;
grant execute on function public.restore_trashed_post(uuid,uuid),public.list_trashed_posts(uuid,uuid,integer) to authenticated;
notify pgrst, 'reload schema';
