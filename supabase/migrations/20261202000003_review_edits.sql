-- A waived requirement is distinct from a file version and from client approval.
alter table public.deliverables add column skipped boolean not null default false,
  add constraint skipped_without_version check (not skipped or (not required and current_version_id is null));

create function private.restore_uploaded_requirement() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.skipped and new.current_version_id is not null then
    new.required := true;
    new.skipped := false;
  end if;
  return new;
end $$;
create trigger restore_uploaded_requirement before update of current_version_id on public.deliverables
for each row execute function private.restore_uploaded_requirement();

create function public.set_deliverables_skipped(p_content uuid, p_items uuid[], p_skip boolean)
returns void language plpgsql security definer set search_path='' as $$
declare d public.deliverables; c public.content_items;
begin
  select * into c from public.content_items where id=p_content;
  if not found or not private.can_access_content(c.id) then perform private.fail('not_found'); end if;
  if c.publication_status in ('published','cancelled') then perform private.fail('invalid_transition'); end if;
  for d in select * from public.deliverables where content_id=c.id and id=any(p_items) order by id for update loop
    if (private.has_perm(c.workspace_id,'contents.manage') or
      (private.has_perm(c.workspace_id,'files.upload') and (auth.uid() in (c.editor_id,d.assignee_id)
       or exists(select 1 from public.content_assignees ca where ca.content_id=c.id and ca.user_id=auth.uid())
       or exists(select 1 from public.tasks t where t.deliverable_id=d.id and t.assignee_id=auth.uid() and t.status not in ('done','cancelled'))))) is not true
    then perform private.fail('permission_denied'); end if;
    if d.current_version_id is null and (d.required or d.skipped) and d.skipped <> p_skip then
      update public.deliverables set skipped=p_skip, required=not p_skip where id=d.id;
      perform private.log_activity(c.workspace_id,'deliverable',d.id,'deliverable.requirement_changed',c.client_id,c.id,jsonb_build_object('skipped',p_skip));
    end if;
  end loop;
  perform private.recompute_content(c.id);
end $$;
revoke all on function public.set_deliverables_skipped(uuid,uuid[],boolean) from public,anon;
grant execute on function public.set_deliverables_skipped(uuid,uuid[],boolean) to authenticated;

do $$
declare definition text;
begin
  definition := pg_get_functiondef('public.portal_get(text,text)'::regprocedure);
  execute replace(definition,'where d.content_id = c.id and d.client_facing)', 'where d.content_id = c.id and d.client_facing and not d.skipped)');
  definition := pg_get_functiondef('private.task_deliverable_ready(public.tasks)'::regprocedure);
  execute replace(definition,'if v_current is null then return false;', 'if v_current is null then return t.kind <> ''adjustment'' and exists (select 1 from public.deliverables where id=t.deliverable_id and skipped);');
end $$;

create function public.portal_edit_caption(p_token text,p_session text,p_version uuid,p_text text)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.approval_links; d public.deliverables; v public.deliverable_versions; new_id uuid; batch_client uuid;
begin
  l := private.portal_session(p_token,p_session);
  p_text := btrim(p_text);
  if p_text is null or char_length(p_text) not between 1 and 20000 then perform private.fail('validation'); end if;
  select client_id into batch_client from public.approval_batches where id=l.batch_id and status='open' for update;
  if not found then perform private.fail('invalid_transition','batch_closed'); end if;
  select d0.* into d from public.deliverables d0
    join public.deliverable_versions v0 on v0.deliverable_id=d0.id
    join private.portal_batch_items i on i.content_id=d0.content_id and i.batch_id=l.batch_id
    join public.content_items c on c.id=i.content_id and c.workspace_id=l.workspace_id and c.client_id=batch_client
    where v0.id=p_version and d0.client_facing and d0.kind='caption'
      and c.deleted_at is null and c.archived_at is null and c.publication_status not in ('published','cancelled','scheduled')
    for update of d0;
  if not found then perform private.fail('not_found'); end if;
  select * into v from public.deliverable_versions where id=p_version;
  if d.current_version_id is distinct from v.id or v.released_at is null or v.status not in ('pending','approved') then
    perform private.fail('stale_version'); end if;
  if v.text_content=p_text then return v.id; end if;
  perform private.allow_state_change();
  insert into public.deliverable_versions(workspace_id,deliverable_id,version_number,text_content,change_reason,released_at)
    values(d.workspace_id,d.id,v.version_number+1,p_text,'Legenda editada pelo cliente no link de aprovação',now()) returning id into new_id;
  if v.status='pending' then update public.deliverable_versions set status='superseded' where id=v.id; end if;
  update public.deliverables set current_version_id=new_id,approval_status='pending' where id=d.id;
  perform private.log_activity(d.workspace_id,'deliverable',d.id,'version.created',batch_client,d.content_id,jsonb_build_object('source','portal','version',v.version_number+1));
  perform private.recompute_content(d.content_id);
  return new_id;
end $$;
revoke all on function public.portal_edit_caption(text,text,uuid,text) from public;
grant execute on function public.portal_edit_caption(text,text,uuid,text) to anon,authenticated;
notify pgrst,'reload schema';
