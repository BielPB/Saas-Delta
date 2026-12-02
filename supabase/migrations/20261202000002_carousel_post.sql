-- Create the post and its ordered first version in a single transaction.
create function public.create_carousel_post(p_ws uuid, p_client uuid, p_format uuid, p_title text,
  p_fields jsonb, p_assets uuid[], p_drive jsonb default '[]') returns uuid
language plpgsql security invoker set search_path='' as $$
declare post uuid; target uuid; slide jsonb; asset uuid; ids uuid[] := p_assets; first_link text;
begin
  if not exists(select 1 from public.content_formats where id=p_format and workspace_id=p_ws and key='carousel')
    or jsonb_typeof(p_drive) is distinct from 'array' or p_assets is null
    or cardinality(p_assets)+jsonb_array_length(p_drive) not between 1 and 60 then
    raise exception 'validation: carousel'; end if;
  if exists(select 1 from unnest(p_assets) x where not exists(
    select 1 from public.file_assets a where a.id=x and a.client_id=p_client and a.workspace_id=p_ws
    and a.status='available' and a.mime_type like 'image/%' and a.archived_at is null))
    then raise exception 'validation: images'; end if;
  post := public.create_content(p_ws,p_client,p_format,p_title,p_fields);
  select id into strict target from public.deliverables where content_id=post and kind='carousel';
  for slide in select * from jsonb_array_elements(p_drive) loop
    if coalesce(slide->>'id','') !~ '^[A-Za-z0-9_-]{10,200}$' then raise exception 'validation: drive'; end if;
    insert into public.file_assets(workspace_id,client_id,provider,drive_file_id,name,category,created_by)
      values(p_ws,p_client,'drive',slide->>'id',left(coalesce(slide->>'name','Slide'),200),'carousel',auth.uid())
      on conflict (workspace_id,drive_file_id) do nothing;
    select id into strict asset from public.file_assets where workspace_id=p_ws and client_id=p_client
      and drive_file_id=slide->>'id' and archived_at is null and status='available'
      and (mime_type is null or mime_type like 'image/%');
    ids := array_append(ids,asset);
    first_link := coalesce(first_link,'https://drive.google.com/file/d/'||(slide->>'id')||'/view');
  end loop;
  perform public.add_deliverable_version(target,null,ids,first_link,null);
  return post;
end $$;
revoke all on function public.create_carousel_post(uuid,uuid,uuid,text,jsonb,uuid[],jsonb) from public,anon;
grant execute on function public.create_carousel_post(uuid,uuid,uuid,text,jsonb,uuid[],jsonb) to authenticated;
notify pgrst,'reload schema';
