-- Public artwork may only use the current released, client-facing media of a shareable batch.
create function public.approval_card_art(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('client',c.name,'name',b.name,'month',b.period_month,'video',b.video_link,
    'workspace', b.workspace_id, 'client_id', b.client_id, 'path', (
      select coalesce(a.thumbnail_path, case when a.mime_type in ('image/jpeg','image/png','image/webp')
        and a.size_bytes <= 524288 then a.storage_path end)
      from private.portal_batch_items i
      join public.content_items post on post.id=i.content_id and post.archived_at is null and post.deleted_at is null
      join public.deliverables d on d.content_id=i.content_id and d.client_facing
      join public.deliverable_versions v on v.id=d.current_version_id and v.released_at is not null
      join public.deliverable_version_assets va on va.version_id=v.id
      join public.file_assets a on a.id=va.asset_id and a.workspace_id=b.workspace_id and a.client_id=b.client_id
      where i.batch_id=b.id and a.provider='supabase' and a.storage_bucket='workspace-files'
        and a.status='available' and a.archived_at is null and d.kind in ('cover','video','image','carousel')
        and (a.thumbnail_path is not null or (a.mime_type in ('image/jpeg','image/png','image/webp') and a.size_bytes<=524288))
      order by i.position, case when d.kind='cover' then 0 else 1 end, va.position, a.id limit 1))
  from public.approval_links l join public.approval_batches b on b.id=l.batch_id
  join public.clients c on c.id=b.client_id
  where public.approval_share_label(p_token) is not null and l.token_hash=extensions.digest(p_token,'sha256');
$$;
revoke all on function public.approval_card_art(text) from public, anon, authenticated;
grant execute on function public.approval_card_art(text) to service_role;
notify pgrst, 'reload schema';
