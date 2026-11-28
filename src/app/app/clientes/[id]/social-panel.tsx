import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { integrations } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import type { SocialPost } from "@/lib/meta";
import { Panel } from "@/components/ui/primitives";
import { SocialForm } from "./social-form";

export async function SocialPanel({ ws, client, manage, publish, tz, page }: { ws: string; client: string; manage: boolean; publish: boolean; tz: string; page:number }) {
  const sb = await createClient();
  const [bindings, accounts] = await Promise.all([
    sb.from("social_client_pages").select("id,page_id,page_name,instagram_username,cursors,synced_at").eq("workspace_id",ws).eq("client_id",client).order("page_name"),
    manage && integrations.meta() ? createAdminClient().from("meta_connections").select("account_id,account_name,pages").eq("workspace_id",ws) : { data: [], error: null },
  ]);
  const pages = bindings.data ?? [];
  const byId = new Map(pages.map(b => [b.id,b]));
  const feed = pages.length ? await sb.from("social_publications").select("page_link,details,content_id,fetched_at,reach,insights_at,content_items(title,code)", {count:"exact"})
    .in("page_link",pages.map(b => b.id)).order("published_at",{ascending:false}).order("page_link").order("network").order("remote_id").range((page-1)*24,page*24-1)
    : {data:[],error:null,count:0};
  const choices = (accounts.data ?? []).flatMap(a => (a.pages as {id:string;name:string}[]).map(p => ({ key: a.account_id+"/"+p.id, label: p.name+" · "+a.account_name, id:p.id })))
    .filter(p => !bindings.data?.some(b => b.page_id === p.id));
  return <div className="space-y-4">
    <Panel title="Contas sociais" actions={<Link className="text-sm text-accent-ink" href={`/app/calendario?cliente=${client}`}>Ver calendário</Link>}>
      {bindings.error ? <p role="alert">Não foi possível carregar as contas vinculadas.</p> : !bindings.data?.length && <p className="text-sm text-muted">Nenhuma Página vinculada a este cliente.</p>}
      {manage && (choices.length ? <SocialForm client={client}>
        <select required name="page" aria-label="Página do cliente" defaultValue="" className="max-w-full rounded-lg border border-border bg-surface p-2"><option disabled value="">Selecione uma Página</option>{choices.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        <button name="action" value="link" className="rounded-md bg-accent px-3 py-2 font-semibold text-accent-fg">Vincular Página</button>
      </SocialForm> : <Link href="/app/integracoes" className="text-sm text-accent-ink underline">Gerenciar conexões Meta</Link>)}
    </Panel>
    {bindings.data?.map(b => <Panel key={b.id} title={b.page_name}>
      <p className="text-sm text-muted">{b.instagram_username && `@${b.instagram_username} · `}{b.synced_at ? `Atualizado em ${formatDateTime(b.synced_at,tz)}` : "Aguardando primeira sincronização"}</p>
      {manage && <SocialForm client={client}><input type="hidden" name="id" value={b.id}/>
        <button name="action" value="sync" className="rounded-md border border-border px-3 py-2 font-medium">Atualizar publicações</button>
        <button name="action" value="unlink" className="text-muted underline">Desvincular Página</button></SocialForm>}
      {manage && Object.keys(b.cursors).length > 0 && <SocialForm client={client}><input type="hidden" name="id" value={b.id}/>
        <button name="action" value="more" className="text-accent-ink underline">Importar publicações anteriores</button></SocialForm>}
    </Panel>)}
    {pages.length > 0 && <Panel title="Publicações nas redes">
      {feed.error && <p role="alert">Falha ao carregar as publicações.</p>}
      {!feed.error && !feed.count && <p className="text-sm text-muted">Nenhuma publicação sincronizada.</p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{feed.data?.map(row => {
        const p = row.details as SocialPost;
        const b = byId.get(row.page_link)!;
        const content = row.content_items as unknown as {title:string;code:number} | null;
        return <article key={b.id+p.network+p.id} className="min-w-0 overflow-hidden rounded-xl border border-border">
          {p.video ? <video controls playsInline preload="none" poster={p.image} src={p.video} className="max-h-80 w-full bg-black object-contain"/> : p.image && <img loading="lazy" alt="" src={p.image} className="max-h-80 w-full object-contain"/>}
          <div className="space-y-2 p-3"><p className="text-xs font-semibold">{p.network} · {p.network === "Instagram" && b.instagram_username ? "@"+b.instagram_username : b.page_name}</p>
            <time dateTime={p.date} className="text-xs text-muted">{formatDateTime(p.date,tz)}</time><p className="whitespace-pre-line break-words text-sm">{p.text}</p>
            {(p.likes != null || p.comments != null) && <p className="text-xs text-muted">{[p.likes != null && `${p.likes} curtidas`,p.comments != null && `${p.comments} comentários`].filter(Boolean).join(" · ")}</p>}
            <p className="text-xs text-muted">Consultado em {formatDateTime(row.fetched_at,tz)}</p>
            {row.reach != null && <p className="text-xs">Alcance: {row.reach} contas · {formatDateTime(row.insights_at,tz)}</p>}
            {manage && p.network === "Instagram" && <SocialForm client={client}><input type="hidden" name="id" value={b.id}/><input type="hidden" name="remote" value={p.id}/>
              <button name="action" value="reach" className="text-xs text-accent-ink underline">Consultar alcance</button></SocialForm>}
            {row.content_id && <Link href={`/app/conteudos/${row.content_id}`} className="block text-sm font-medium text-accent-ink">{content?.title ?? "Abrir conteúdo"} →</Link>}
            {publish && <details><summary className="cursor-pointer text-xs text-muted">{row.content_id ? "Alterar associação" : "Associar ao conteúdo do CRM"}</summary>
              <SocialForm client={client}><input type="hidden" name="id" value={b.id}/><input type="hidden" name="network" value={p.network}/><input type="hidden" name="remote" value={p.id}/>
                <label className="w-full">Código do conteúdo
                  <input type="number" min="1" step="1" name="code" defaultValue={content?.code} placeholder="# do conteúdo" className="mt-1 w-full rounded-md border border-border bg-surface p-2" />
                </label>
                <button name="action" value="match" className="text-accent-ink underline">Salvar associação</button>
              </SocialForm></details>}
          </div></article>;
      })}</div>
      <nav className="mt-3 flex gap-4 text-sm text-accent-ink" aria-label="Publicações sincronizadas">
        {page > 1 && <Link href={`?aba=redes&pagina=${page-1}`}>Anteriores</Link>}
        {(feed.count ?? 0) > page*24 && <Link href={`?aba=redes&pagina=${page+1}`}>Próximas</Link>}
      </nav>
    </Panel>}
  </div>;
}
