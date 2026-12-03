import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/primitives";
import { postBlockers, signPaths } from "@/lib/data";
import { stageLabel, type ContentStage } from "@/lib/domain";
import { formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { ClientLogo } from "./client-logo";
import { getClientRecord } from "./client-record";

export default async function ClientLayout({ params, children }: { params: Promise<{ id: string }>; children: ReactNode }) {
  const { id } = await params;
  const { ctx, client } = await getClientRecord(id);
  const [nextDelivery, logos] = await Promise.all([
    loadNextDelivery(ctx.workspace.id, id),
    client.logo_path ? signPaths([client.logo_path], 3600) : null,
  ]);
  return (
    <>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-5 sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <ClientLogo workspaceId={ctx.workspace.id} clientId={id} name={client.name as string} canEdit={ctx.can("clients.manage")}
            src={logos?.get(client.logo_path) ?? null} />
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 break-words text-xl font-bold tracking-tight sm:text-2xl">
              {client.name as string}
              {client.is_sensitive && <Badge tone="warning">Sensível</Badge>}
              {client.status !== "active" && <Badge>{client.status === "archived" ? "Arquivado" : "Inativo"}</Badge>}
            </h1>
            <p className="wrap-anywhere whitespace-normal text-[13px] text-muted">{[client.segment, client.company_name, client.instagram].filter(Boolean).join(" · ") || "Cliente"}</p>
          </div>
        </div>
      </header>

      <section aria-label="Próxima entrega" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 wrap-anywhere">
        <h2 className="text-xs font-medium text-muted">Próxima entrega</h2>
        {nextDelivery ? (
          <>
            <Link className="font-semibold hover:underline" href={`/app/conteudos/${nextDelivery.id}`}>{nextDelivery.title}</Link>
            <p className="mt-1 text-sm text-muted">{nextDelivery.label} · {formatDateTime(nextDelivery.at, ctx.workspace.timezone)} · {nextDelivery.detail}</p>
          </>
        ) : <p className="text-sm">Nenhum conteúdo em aberto com data definida.</p>}
      </section>

      {children}
    </>
  );
}

async function loadNextDelivery(ws: string, client: string) {
  const sb = await createClient();
  // Use the delivery deadline first, then the publication date for posts without a deadline.
  const fields = ["due_at", "scheduled_at", "planned_publish_at"] as const;
  const candidates = await Promise.all(fields.map(async (field, index) => {
    let query = sb.from("content_items").select("id, title, stage, due_at, scheduled_at, planned_publish_at")
      .eq("workspace_id", ws).eq("client_id", client).is("archived_at", null)
      .not("stage", "in", "(published,cancelled)").not(field, "is", null);
    for (const prior of fields.slice(0, index)) query = query.is(prior, null);
    const { data, error } = await query.order(field).order("id").limit(1).maybeSingle();
    if (error) throw error;
    return data && { id: data.id as string, title: data.title as string, stage: data.stage as ContentStage,
      at: data[field] as string, label: field === "due_at" ? "Prazo de entrega" : "Publicação" };
  }));
  const next = candidates.filter((row) => row !== null).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  if (!next) return null;
  const blockers = (await postBlockers([next.id])).get(next.id);
  const detail = blockers?.adjust.length ? `Ajustar: ${blockers.adjust.join(", ")}`
    : blockers?.missing.length ? `Falta entregar: ${blockers.missing.join(", ")}` : stageLabel[next.stage];
  return { ...next, detail };
}
