import Link from "next/link";
import { postThumbs } from "@/lib/data";
import { MediaPreview } from "../clientes/[id]/post-grid";
import { requirePermission } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/utils";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { RestoreButton } from "./restore-button";

export const metadata = { title: "Lixeira" };
type Item = { id: string; code: number; title: string; client_name: string; format_name: string; deleted_at: string };

export default async function TrashPage({ searchParams }: { searchParams: Promise<{ cliente?: string; pagina?: string }> }) {
  const ctx = await requirePermission("contents.delete");
  const params = await searchParams;
  const client = isUuid(params.cliente) ? params.cliente : null;
  const page = Math.max(1, Math.min(100000, Number(params.pagina) || 1) | 0);
  const sb = await createClient();
  const { data, error } = await sb.rpc("list_trashed_posts", { p_ws: ctx.workspace.id, p_client: client, p_offset: (page - 1) * 30 });
  const items: Item[] = data ?? [];
  const visible = items.slice(0, 30);
  const previews = await postThumbs(visible.map(post => post.id));
  const href = (n: number) => `/app/lixeira?pagina=${n}${client ? "&cliente=" + client : ""}`;
  return <>
    <Link href={client ? `/app/clientes/${client}` : "/app/pipeline"} className="mb-3 inline-block text-sm text-muted hover:underline">← {client ? "Voltar ao cliente" : "Voltar ao pipeline"}</Link>
    <PageHeader title="Lixeira" description="Restaure posts e vídeos no planejamento original. Para compartilhar um post restaurado, envie um novo link de aprovação." />
    {error ? <p role="alert">{error.code === "PGRST202" ? "Aplique a migração da lixeira no Supabase para acessar os posts excluídos." : "Não foi possível carregar a lixeira. Atualize a página."}</p>
      : items.length ? <ul className="divide-y divide-border rounded-lg border border-border bg-surface">{visible.map(post => {
        const preview = previews.get(post.id);
        return <li key={post.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="relative h-24 w-20 shrink-0 overflow-hidden rounded-md border border-border sm:h-28 sm:w-24" role="img" aria-label={`Prévia de ${post.title}`}>
            <MediaPreview thumb={preview?.url ?? null} video={preview?.video ?? null} link={preview?.link ?? false} showPlay={false} />
          </div>
          <div className="min-w-[8rem] flex-1"><p className="wrap-anywhere text-sm font-semibold">{post.title}</p>
            <p className="wrap-anywhere text-xs text-muted">{post.client_name} · {post.format_name} #{post.code} · Excluído em {formatDateTime(post.deleted_at, ctx.workspace.timezone)}</p></div>
          <RestoreButton id={post.id} title={post.title} />
        </li>;
      })}</ul> : <EmptyState title={page === 1 ? "Lixeira vazia" : "Nenhum post nesta página"} />}
    <nav aria-label="Paginação" className="mt-3 flex gap-4 text-sm">
      {page > 1 && <Link href={href(page - 1)}>Anterior</Link>}
      {items.length > 30 && <Link href={href(page + 1)}>Próxima</Link>}
    </nav>
  </>;
}
