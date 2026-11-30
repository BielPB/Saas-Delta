create table public.month_copy_batches (
  id uuid primary key,
  workspace_id uuid not null,
  client_id uuid not null,
  source_month date not null,
  target_month date not null,
  created_at timestamptz not null default now(),
  copy_ids uuid[] not null default '{}',
  undone_at timestamptz,
  foreign key (workspace_id,client_id) references public.clients(workspace_id,id) on delete cascade
);
create index month_copy_client on public.month_copy_batches(client_id,target_month);
alter table public.month_copy_batches enable row level security;
revoke all on public.month_copy_batches from public,anon,authenticated;
grant select on public.month_copy_batches to authenticated;
create policy copy_batches_read on public.month_copy_batches for select to authenticated
using (private.can_access_client(workspace_id,client_id));

create function public.change_posts_month(p_ws uuid,p_client uuid,p_ids uuid[],p_source date,p_target date,p_batch uuid default null)
returns integer language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare c public.content_items%rowtype; copies uuid[] := '{}'; n integer := 0; shifted timestamptz; delta interval;
begin
  perform private.require_perm(p_ws,'contents.manage');
  if not private.can_access_client(p_ws,p_client) then perform private.fail('permission_denied','client'); end if;
  if coalesce(cardinality(p_ids),0)=0 or p_source is null or p_target is null or p_target=p_source
    or extract(day from p_target)<>1 or extract(day from p_source)<>1 then perform private.fail('validation','month'); end if;
  delta := age(p_target::timestamp,p_source::timestamp);
  if p_batch is not null then
    if p_target <> (p_source + interval '1 month')::date then perform private.fail('validation','target'); end if;
    insert into public.month_copy_batches(id,workspace_id,client_id,source_month,target_month)
      values(p_batch,p_ws,p_client,p_source,p_target) on conflict(id) do nothing;
    if not found then
      select cardinality(copy_ids) into strict n from public.month_copy_batches where id=p_batch and workspace_id=p_ws
        and client_id=p_client and source_month=p_source and target_month=p_target and undone_at is null;
      return n;
    end if;
  end if;
  for c in select * from public.content_items where id=any(p_ids) and workspace_id=p_ws and client_id=p_client
    and archived_at is null and deleted_at is null and publication_status<>'cancelled'
    and date_trunc('month',coalesce(planned_publish_at,created_at))::date=p_source order by id for update
  loop
    shifted := coalesce(c.planned_publish_at,c.created_at) + delta;
    if p_batch is null then
      perform public.move_publication(c.id,shifted);
    else
      copies := array_append(copies,public.create_content(p_ws,p_client,c.format_id,c.title,jsonb_build_object(
        'service_id',c.service_id,'briefing',c.briefing,'objective',c.objective,'channel',c.channel,
        'planned_publish_at',case when c.planned_publish_at is null then p_target + time '12:00' else shifted end
      )));
    end if;
    n := n+1;
  end loop;
  if n <> cardinality(p_ids) then perform private.fail('stale_version','selection'); end if;
  if p_batch is not null then update public.month_copy_batches set copy_ids=copies where id=p_batch; end if;
  return n;
end $$;

create function public.undo_month_copy(p_ws uuid,p_client uuid,p_batch uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare b public.month_copy_batches%rowtype; post_id uuid; n integer := 0;
begin
  perform private.require_perm(p_ws,'contents.delete');
  if not private.can_access_client(p_ws,p_client) then perform private.fail('permission_denied','client'); end if;
  select * into strict b from public.month_copy_batches where id=p_batch and workspace_id=p_ws and client_id=p_client for update;
  if b.undone_at is not null then return 0; end if;
  for post_id in select id from public.content_items where workspace_id=p_ws and client_id=p_client and id=any(b.copy_ids)
    and deleted_at is null order by id for update loop
    perform public.delete_client_post(p_ws,p_client,post_id);
    n := n+1;
  end loop;
  update public.month_copy_batches set undone_at=now() where id=p_batch;
  return n;
end $$;
revoke all on function public.change_posts_month(uuid,uuid,uuid[],date,date,uuid),public.undo_month_copy(uuid,uuid,uuid) from public,anon;
grant execute on function public.change_posts_month(uuid,uuid,uuid[],date,date,uuid),public.undo_month_copy(uuid,uuid,uuid) to authenticated;

create function public.create_linked_posts(p_ws uuid,p_client uuid,p_format uuid,p_planned timestamptz,p_items jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare item jsonb; post uuid; target uuid; n integer := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 60 then
    raise exception 'validation: items'; end if;
  for item in select * from jsonb_array_elements(p_items) loop
    if coalesce(item->>'url','') !~ '^https://' then raise exception 'validation: link'; end if;
    post := public.create_content(p_ws,p_client,p_format,item->>'title',jsonb_build_object(
      'service_id',item->>'serviceId','planned_publish_at',p_planned));
    select id into strict target from public.deliverables where content_id=post and kind in ('image','carousel') order by position limit 1;
    perform public.add_deliverable_version(target,null,'{}'::uuid[],item->>'url',null);
    n := n+1;
  end loop;
  return n;
end $$;
revoke all on function public.create_linked_posts(uuid,uuid,uuid,timestamptz,jsonb) from public,anon;
grant execute on function public.create_linked_posts(uuid,uuid,uuid,timestamptz,jsonb) to authenticated;
