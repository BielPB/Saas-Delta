create table public.meta_connections (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id text not null,
  account_name text not null,
  pages jsonb not null,
  token_encrypted text not null,
  expires_at timestamptz,
  primary key (workspace_id, account_id)
);
alter table public.meta_connections enable row level security;
revoke all on public.meta_connections from public, anon, authenticated;
grant select, insert, update, delete on public.meta_connections to service_role;
