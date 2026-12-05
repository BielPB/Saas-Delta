-- RLS governs ordinary row operations. Browser roles do not need table
-- administration privileges, including on older installations with broad grants.
revoke truncate, references, trigger on all tables in schema public from public, anon, authenticated;
revoke create on schema public from public, anon, authenticated;

create or replace function private.can_access_client(p_ws uuid, p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member(p_ws)
    and (p_client is null or exists (
      select 1 from public.clients c where c.workspace_id = p_ws and c.id = p_client and c.deleted_at is null
    ))
    and (private.has_perm(p_ws, 'clients.view_all') or exists (
      select 1 from public.client_members cm
      where cm.workspace_id = p_ws and cm.client_id = p_client and cm.user_id = (select auth.uid())
    ))
$$;

drop policy if exists links_select on public.approval_links;
create policy links_select on public.approval_links for select to authenticated
using (private.has_perm(workspace_id, 'approvals.manage') and exists (
  select 1 from public.approval_batches b
  where b.id = approval_links.batch_id and b.workspace_id = approval_links.workspace_id
    and private.can_access_client(b.workspace_id, b.client_id)
));

-- On the clients table itself, use the row directly. INSERT ... RETURNING
-- must see the new row before a separate stable lookup can see it.
alter policy clients_select on public.clients using (
  private.is_member(workspace_id) and (
    private.has_perm(workspace_id, 'clients.view_all') or exists (
      select 1 from public.client_members cm where cm.workspace_id = clients.workspace_id
        and cm.client_id = clients.id and cm.user_id = (select auth.uid())
    )
  )
);

-- Called only inside privileged workflow functions.
revoke execute on function private.reflow_month_feed(uuid,uuid,date) from public, anon, authenticated;
