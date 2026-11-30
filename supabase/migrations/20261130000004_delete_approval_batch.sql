-- Keep the version decisions and the original items for the content history.
alter table public.approval_batches add column deleted_at timestamptz;
create policy batches_not_deleted on public.approval_batches as restrictive
  for select to authenticated using (deleted_at is null);

create function public.delete_approval_batch(p_ws uuid, p_batch uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.approval_batches%rowtype;
begin
  perform private.require_perm(p_ws, 'approvals.manage');
  select * into b from public.approval_batches
    where id = p_batch and workspace_id = p_ws for update;
  if not found or not private.can_access_client(p_ws, b.client_id) then
    perform private.fail('not_found', 'batch');
  end if;
  if b.deleted_at is not null then return; end if;
  perform public.revoke_approval_link(l.id) from public.approval_links l
    where l.batch_id = b.id and l.revoked_at is null;
  update public.approval_batches set deleted_at = now(), status = 'closed' where id = b.id;
  perform private.audit(p_ws, 'approval.batch_deleted', 'approval_batch', b.id);
end $$;
revoke all on function public.delete_approval_batch(uuid, uuid) from public, anon;
grant execute on function public.delete_approval_batch(uuid, uuid) to authenticated;

-- Serialize new links with deletion, including rotations from an already-open tab.
create function private.require_live_approval_batch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.approval_batches where id = new.batch_id and deleted_at is null for share;
  if not found then perform private.fail('not_found', 'batch'); end if;
  return new;
end $$;
create trigger approval_links_live_batch before insert on public.approval_links
  for each row execute function private.require_live_approval_batch();
create trigger approval_items_live_batch before insert on public.approval_batch_items
  for each row execute function private.require_live_approval_batch();
notify pgrst, 'reload schema';
