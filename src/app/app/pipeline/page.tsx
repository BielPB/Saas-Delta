import { Trash2 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import type { Metadata } from "next";
import Link from "next/link";
import { getContext } from "@/lib/auth";
import {
  contentFilters, listClientsLite, listContents, listFormats, listMembers, listServicesLite, parseFilters, pipelineExtras, qs, thumbnails,
} from "@/lib/data";
import { cn } from "@/lib/utils";
import { FilterBar } from "@/components/content/filter-bar";
import { PipelineBoard } from "@/components/content/pipeline-board";
import { NewPostButton } from "@/components/content/new-post-button";
import { columnOf } from "@/lib/board";
import { formatGroups } from "@/lib/post-status";

export const metadata: Metadata = { title: "Pipeline de produção" };

/** Hides cancelled items and contents published more than 14 days ago. */
function boardRows<T extends { stage: string; published_at: string | null }>(rows: T[]) {
  const cutoff = Date.now() - 14 * 864e5;
  return rows.filter((r) => r.stage !== "cancelled" && !(r.stage === "published" && r.published_at && new Date(r.published_at).getTime() < cutoff));
}

export default async function PipelinePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await getContext();
  const f = parseFilters(contentFilters, await searchParams);
  const ws = ctx.workspace.id;
  const [{ rows }, clients, services, formats, members] = await Promise.all([
    listContents(ws, { ...f, publicacao: undefined }, { limit: 400 }),
    listClientsLite(ws), listServicesLite(ws), listFormats(ws), listMembers(ws),
  ]);
  const visible = boardRows(rows);
  const [thumb, extras] = await Promise.all([thumbnails(visible), pipelineExtras(ws, visible.map((r) => r.id))]);
  const byUser = new Map(members.filter((m) => m.user_id).map((m) => [m.user_id, m]));
  const fmtKey = new Map(formats.map((x) => [x.id, x.key]));
  const hrefOf = (r: (typeof visible)[number]) => {
    const g = formatGroups.find((x) => x.formats.includes(fmtKey.get(r.format_id) ?? ""))?.key ?? "posts";
    return `/app/clientes/${r.client_id}?aba=${g}&mes=${(r.planned_publish_at ?? r.created_at).slice(0, 7)}&post=${r.id}`;
  };

  const items = visible.map((r) => {
    const who = byUser.get(extras.assignees.get(r.id)?.[0] ?? "");
    return {
      id: r.id, code: r.code, title: r.title, client: r.clients?.name ?? "", clientId: r.client_id, stage: r.stage, approval: r.approval_status,
      column: columnOf(r), movable: !r.template_id, href: hrefOf(r),
      thumb: thumb(r), aspect: r.content_formats?.aspect_ratio ?? null, planned: r.scheduled_at ?? r.planned_publish_at, due: r.due_at,
      service: r.client_services ? { name: r.client_services.name, color: r.client_services.color } : null,
      format: r.content_formats?.name ?? "Conteúdo",
      deliverables: extras.deliverables.get(r.id) ?? [],
      assignee: who ? { name: who.full_name, avatar: who.avatar_url } : null,
    };
  });

  const client = clients.find((c) => c.id === f.cliente);
  const service = services.find((s) => s.id === f.servico);
  const title = service?.name ?? client?.name ?? "Todos os projetos";
  const total = items.length;
  const ready = items.filter((i) => i.column === "ready").length;
  const inApproval = items.filter((i) => i.stage === "client_approval").length;
  const kindStat = (k: string) => {
    const withKind = items.filter((i) => i.deliverables.some((d) => d.kind === k));
    return { done: withKind.filter((i) => i.deliverables.some((d) => d.kind === k && d.done)).length, total: withKind.length };
  };
  const stats = [["video", "vídeos"], ["cover", "capas"], ["caption", "legendas"]].map(([k, label]) => ({ label, ...kindStat(k) })).filter((s) => s.total > 0);
  const createOptions = {
    clients: clients.map((c) => ({ id: c.id, name: c.name })),
    formats: formats.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name })),
    services: services.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, client_id: x.client_id })),
    defaultClient: client?.id,
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">
            Projetos{client ? <> / <span className={service ? "" : "text-fg"}>{client.name}</span></> : null}
          </p>
          <h1 className="mt-1 break-words text-xl font-bold tracking-tight sm:text-2xl">{title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <nav aria-label="Visão" className="flex rounded-full border border-border bg-surface p-1 text-sm font-semibold">
            <span aria-current="page" className="rounded-full bg-accent px-3 py-1.5 text-accent-fg sm:px-4">Produção</span>
            <Link href={`/app/aprovacoes${qs({}, { cliente: f.cliente })}`} className="flex items-center gap-2 rounded-full px-3 py-1.5 text-muted transition-colors hover:text-fg sm:px-4">
              Aprovação
              <span className={cn("tabular flex size-5 items-center justify-center rounded-full text-[11px] font-bold",
                inApproval > 0 ? "bg-accent text-accent-fg" : "bg-surface-3 text-muted")}>{inApproval}</span>
            </Link>
          </nav>
          {ctx.can("contents.delete") && <ButtonLink size="icon-sm" aria-label="Abrir lixeira" title="Abrir lixeira" href={f.cliente ? `/app/lixeira?cliente=${f.cliente}` : "/app/lixeira"}><Trash2 aria-hidden /></ButtonLink>}
          {ctx.can("contents.manage") && <NewPostButton options={createOptions} />}
        </div>
      </div>

      <section aria-label="Progresso" className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-border bg-surface px-4 py-3 sm:mt-5 sm:px-5 sm:py-3.5">
        <p className="flex items-baseline gap-2">
          <span className="tabular text-2xl font-bold text-accent-ink sm:text-3xl">{ready}</span>
          <span className="text-muted">de {total} já saíram da produção</span>
        </p>
        <div className="h-2.5 min-w-40 flex-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={ready} aria-label="Posts que já saíram da produção">
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${total ? (ready / total) * 100 : 0}%` }} />
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {stats.map((s) => <li key={s.label} title={`Posts com ${s.label} já enviados / posts que precisam de ${s.label}`}><strong className="tabular text-fg">{s.done}/{s.total}</strong> {s.label} enviados</li>)}
        </ul>
      </section>

      <div className="my-4 sm:my-5">
        <FilterBar clients={clients} services={services} formats={formats}
          members={members.filter((m) => m.status === "active" && m.user_id).map((m) => ({ id: m.user_id, name: m.full_name }))}
          show={["q", "formato", "aprovacao", "responsavel"]} />
      </div>

      <PipelineBoard canDelete={ctx.can("contents.delete")} canPublish={ctx.can("publications.manage")} canSubmit={ctx.can("approvals.manage") || ctx.can("tasks.manage")} items={items}
        create={ctx.can("contents.manage") ? createOptions : undefined} />
    </>
  );
}
