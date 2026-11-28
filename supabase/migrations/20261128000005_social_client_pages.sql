create table public.social_client_pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  account_id text not null,
  client_id uuid not null,
  page_id text not null,
  page_name text not null,
  instagram_username text,
  cursors jsonb not null default '{}',
  revision integer not null default 0,
  synced_at timestamptz,
  unique (workspace_id, page_id),
  foreign key (workspace_id, account_id) references public.meta_connections on delete cascade,
  foreign key (workspace_id, client_id) references public.clients(workspace_id,id) on delete cascade
);
create index social_client_pages_client on public.social_client_pages(client_id);
alter table public.social_client_pages enable row level security;
revoke all on public.social_client_pages from public, anon, authenticated;
grant select on public.social_client_pages to authenticated;
grant all on public.social_client_pages to service_role;
create policy social_client_read on public.social_client_pages for select to authenticated
using (private.can_access_client(workspace_id,client_id));

create table public.social_publications (
  page_link uuid not null references public.social_client_pages(id) on delete cascade,
  network text not null check (network in ('Facebook','Instagram')),
  remote_id text not null,
  published_at timestamptz not null,
  details jsonb not null,
  fetched_at timestamptz not null default now(),
  reach bigint,
  insights_at timestamptz,
  content_id uuid references public.content_items(id) on delete set null,
  primary key (page_link,network,remote_id)
);
create index social_publications_recent on public.social_publications(page_link,published_at desc);
create index social_publications_content on public.social_publications(content_id) where content_id is not null;
alter table public.social_publications enable row level security;
revoke all on public.social_publications from public, anon, authenticated;
grant select on public.social_publications to authenticated;
grant all on public.social_publications to service_role;
create policy social_publications_read on public.social_publications for select to authenticated
using (exists(select 1 from public.social_client_pages b where b.id = page_link));

create function public.store_social_batch(p_link uuid, p_rev integer, p_batch jsonb, p_more boolean)
returns void language plpgsql set search_path = '' as $$
begin
  update public.social_client_pages set
    page_name = p_batch->>'page_name', instagram_username = p_batch->>'instagram_username',
    cursors = p_batch->'cursors', revision = revision + 1,
    synced_at = case when p_more then synced_at else now() end
    where id = p_link and revision = p_rev;
  if not found then raise exception 'social_binding_changed'; end if;
  insert into public.social_publications(page_link,network,remote_id,published_at,details)
    select p_link, p->>'network',p->>'id',(p->>'date')::timestamptz,p
      from jsonb_array_elements(p_batch->'publications') p
    on conflict(page_link,network,remote_id) do update set details=excluded.details,published_at=excluded.published_at,fetched_at=now();
end $$;
revoke all on function public.store_social_batch(uuid,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.store_social_batch(uuid,integer,jsonb,boolean) to service_role;

create function public.link_social_publication(p_link uuid,p_network text,p_remote text,p_content uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare b public.social_client_pages%rowtype;
begin
  select * into strict b from public.social_client_pages where id=p_link;
  if not private.can_access_client(b.workspace_id,b.client_id) or not private.has_perm(b.workspace_id,'publications.manage') then
    raise exception 'permission_denied';
  end if;
  if p_content is not null and not exists(select 1 from public.content_items c where c.id=p_content and c.workspace_id=b.workspace_id and c.client_id=b.client_id and c.archived_at is null) then
    raise exception 'invalid_content';
  end if;
  update public.social_publications set content_id=p_content where page_link=p_link and network=p_network and remote_id=p_remote;
  if not found then raise exception 'missing_publication'; end if;
end $$;
revoke all on function public.link_social_publication(uuid,text,text,uuid) from public,anon;
grant execute on function public.link_social_publication(uuid,text,text,uuid) to authenticated;

alter table public.content_items add column social_page_id uuid references public.social_client_pages(id) on delete set null;

create function public.schedule_social_destination(p_content uuid,p_scheduled_at timestamptz,p_channel text,p_override_reason text,p_page uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.content_items%rowtype;
begin
  c := private.lock_content_for_publication(p_content);
  if p_page is not null and (p_channel is null or p_channel not in ('facebook','instagram') or not exists (
    select 1 from public.social_client_pages b where b.id=p_page and b.workspace_id=c.workspace_id and b.client_id=c.client_id
    and (p_channel='facebook' or b.instagram_username is not null)
  )) then raise exception 'invalid_destination'; end if;
  perform public.schedule_publication(p_content,p_scheduled_at,p_channel,p_override_reason);
  update public.content_items set social_page_id=p_page where id=p_content;
end $$;
revoke all on function public.schedule_social_destination(uuid,timestamptz,text,text,uuid) from public,anon;
grant execute on function public.schedule_social_destination(uuid,timestamptz,text,text,uuid) to authenticated;
