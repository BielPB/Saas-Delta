create or replace function public.dashboard_attention(p_ws uuid, p_client uuid)
returns jsonb language plpgsql stable as $$
declare v jsonb; v_stale integer;
begin
  select coalesce(approval_stale_after_days, 3) into v_stale from public.workspace_settings where workspace_id = p_ws;
  select jsonb_build_object(
    'overdue_tasks', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', t.id, 'title', t.title, 'due_at', t.due_at, 'assignee_id', t.assignee_id) x
          from public.tasks t where t.workspace_id = p_ws and (p_client is null or t.client_id = p_client) and t.status not in ('done', 'cancelled', 'blocked') and t.due_at < now()
         order by t.due_at limit 10) s), '[]'),
    'rejected_contents', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title) x from public.content_items c
         where c.workspace_id = p_ws and (p_client is null or c.client_id = p_client) and c.archived_at is null and (c.approval_status = 'rejected' or c.production_status = 'adjustments')
         order by c.updated_at desc limit 10) s), '[]'),
    'stale_approvals', coalesce((select jsonb_agg(x) from (
        select distinct on (c.id) jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'sent_at', b.created_at) x
          from public.content_items c join public.approval_batch_items i on i.content_id = c.id
          join public.approval_batches b on b.id = i.batch_id
         where c.workspace_id = p_ws and (p_client is null or c.client_id = p_client) and c.approval_status in ('awaiting', 'partially_approved')
           and b.created_at < now() - make_interval(days => v_stale)
         order by c.id, b.created_at limit 10) s), '[]'),
    'unapproved_soon', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'at', c.planned_publish_at) x
          from public.content_items c
         where c.workspace_id = p_ws and (p_client is null or c.client_id = p_client) and c.archived_at is null and c.approval_status <> 'approved'
           and c.publication_status in ('planned', 'unscheduled')
           and c.planned_publish_at between now() and now() + interval '72 hours'
         order by c.planned_publish_at limit 10) s), '[]'),
    'missing_files', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', a.id, 'name', a.name, 'client_id', a.client_id) x
          from public.file_assets a where a.workspace_id = p_ws and (p_client is null or a.client_id = p_client) and a.status = 'missing' and a.archived_at is null
         order by a.updated_at desc limit 10) s), '[]'),
    'unconfirmed_published', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'at', c.scheduled_at) x
          from public.content_items c
         where c.workspace_id = p_ws and (p_client is null or c.client_id = p_client) and c.publication_status = 'scheduled' and c.scheduled_at < now()
         order by c.scheduled_at limit 10) s), '[]'),
    'late_publications', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'at', c.planned_publish_at) x
          from public.content_items c
         where c.workspace_id = p_ws and (p_client is null or c.client_id = p_client) and c.archived_at is null and c.publication_status in ('planned', 'ready', 'unscheduled')
           and c.planned_publish_at < now()
         order by c.planned_publish_at limit 10) s), '[]'),
    'clients_below_target', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('client_id', p.client_id, 'name', p.client_name, 'target', p.target, 'produced', p.produced,
                                  'expected', p.expected) x
          from (
            select cl.id client_id, cl.name client_name,
                   coalesce(mt.target, cl.monthly_target) target,
                   (select count(*) from public.content_items ci where ci.client_id = cl.id and ci.archived_at is null
                       and ci.publication_status <> 'cancelled'
                       and (ci.approval_status = 'approved' or ci.publication_status in ('scheduled', 'published'))
                       and coalesce(ci.planned_publish_at, ci.due_at, ci.created_at) >= date_trunc('month', now())
                       and coalesce(ci.planned_publish_at, ci.due_at, ci.created_at) <  date_trunc('month', now()) + interval '1 month') produced,
                   floor(coalesce(mt.target, cl.monthly_target)
                         * extract(day from now()) / extract(day from date_trunc('month', now()) + interval '1 month - 1 day')) expected
              from public.clients cl
              left join public.monthly_targets mt on mt.client_id = cl.id and mt.service_id is null and mt.format_id is null
                                                  and mt.month = date_trunc('month', now())::date
             where cl.workspace_id = p_ws and (p_client is null or cl.id = p_client) and cl.status = 'active') p
         where p.target > 0 and p.produced < p.expected
         order by (p.expected - p.produced) desc limit 10) s), '[]')
  ) into v;
  return v;
end $$;

create or replace function public.dashboard_attention(p_ws uuid)
returns jsonb language sql stable as $$ select public.dashboard_attention(p_ws,null::uuid) $$;
revoke all on function public.dashboard_attention(uuid,uuid) from public,anon;
grant execute on function public.dashboard_attention(uuid,uuid) to authenticated;

alter table public.content_items add column if not exists deleted_at timestamptz;
drop policy if exists content_not_deleted on public.content_items;
create policy content_not_deleted on public.content_items as restrictive for select to authenticated using (deleted_at is null);
create or replace view public.dashboard_approvals with (security_invoker=true) as
select r.workspace_id,c.client_id,r.content_id,r.created_at,r.decision from public.approval_responses r
join public.content_items c on c.workspace_id=r.workspace_id and c.id=r.content_id;
revoke all on public.dashboard_approvals from public,anon,authenticated;
grant select on public.dashboard_approvals to authenticated;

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
  update public.tasks set status='cancelled' where workspace_id=p_ws and content_id=p_post and status not in ('done','cancelled');
  perform private.audit(p_ws,'content.deleted','content',p_post);
end $$;
revoke all on function public.delete_client_post(uuid,uuid,uuid) from public,anon;
grant execute on function public.delete_client_post(uuid,uuid,uuid) to authenticated;

create or replace function public.client_progress(p_ws uuid, p_month date, p_client uuid default null)
returns table (
  client_id uuid, client_name text, client_target integer,
  service_id uuid, service_name text, service_color text, service_target integer,
  planned bigint, videos_ready bigint, covers_ready bigint, captions_ready bigint,
  approved bigint, scheduled bigint, published bigint)
language sql stable as $$
  with month_bounds as (
    select date_trunc('month', p_month)::timestamptz as m0, (date_trunc('month', p_month) + interval '1 month')::timestamptz as m1
  ), c as (
    select ci.*,
      exists (select 1 from public.deliverables d where d.content_id = ci.id and d.kind = 'video'   and d.current_version_id is not null) as v_ok,
      exists (select 1 from public.deliverables d where d.content_id = ci.id and d.kind in ('cover', 'image', 'carousel') and d.current_version_id is not null) as cv_ok,
      exists (select 1 from public.deliverables d where d.content_id = ci.id and d.kind = 'caption' and d.current_version_id is not null) as cp_ok
    from public.content_items ci, month_bounds mb
    where ci.workspace_id = p_ws and ci.archived_at is null and ci.publication_status <> 'cancelled'
      and coalesce(ci.planned_publish_at, ci.due_at, ci.created_at) >= mb.m0
      and coalesce(ci.planned_publish_at, ci.due_at, ci.created_at) <  mb.m1
      and (p_client is null or ci.client_id = p_client)
  ), svc as (
    select cl.id cid, cl.name cname, cl.monthly_target ctarget, s.id sid, s.name sname, s.color scolor, s.monthly_target starget
      from public.clients cl
      left join public.client_services s on s.client_id = cl.id and s.active
     where cl.workspace_id = p_ws and ((p_client is null and cl.status = 'active') or cl.id = p_client)
    union all
    select cl.id, cl.name, cl.monthly_target, null, 'Sem serviço', '#737373', null
      from public.clients cl
     where cl.workspace_id = p_ws and ((p_client is null and cl.status = 'active') or cl.id = p_client)
       and exists (select 1 from public.client_services s where s.client_id = cl.id and s.active)
       and exists (select 1 from c where c.client_id = cl.id and c.service_id is null)
  )
  select svc.cid, svc.cname,
         coalesce((select mt.target from public.monthly_targets mt where mt.client_id = svc.cid and mt.service_id is null
                    and mt.format_id is null and mt.month = date_trunc('month', p_month)::date), svc.ctarget)::integer,
         svc.sid, svc.sname, svc.scolor,
         coalesce((select mt.target from public.monthly_targets mt where mt.client_id = svc.cid and mt.service_id = svc.sid
                    and mt.format_id is null and mt.month = date_trunc('month', p_month)::date), svc.starget)::integer,
         count(c.id),
         count(c.id) filter (where c.v_ok),
         count(c.id) filter (where c.cv_ok),
         count(c.id) filter (where c.cp_ok),
         count(c.id) filter (where c.approval_status = 'approved'),
         count(c.id) filter (where c.publication_status = 'scheduled'),
         count(c.id) filter (where c.publication_status = 'published')
    from svc
    left join c on c.client_id = svc.cid and c.service_id is not distinct from svc.sid
   group by svc.cid, svc.cname, svc.ctarget, svc.sid, svc.sname, svc.scolor, svc.starget
   order by svc.cname, svc.sid is null, svc.sname
$$;

notify pgrst, 'reload schema';
