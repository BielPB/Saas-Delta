"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Check, Trash2 } from "lucide-react";
import type { ApprovalStatus, ContentStage, DeliverableKind } from "@/lib/domain";
import { boardColumns, columnToWork } from "@/lib/board";
import { NewPostButton, type NewPostOptions } from "./new-post-button";
import { Button } from "@/components/ui/button";
import { Dialog, useToast } from "@/components/ui/overlay";
import { deleteClientPost, setPostStatus, submitPost } from "@/app/app/clientes/[id]/post-actions";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/primitives";
import { ApprovalBadge } from "./badges";
import { PublicationDialog } from "./publication-dialog";

export interface BoardItem {
  id: string; code: number; title: string; client: string; stage: ContentStage; approval: ApprovalStatus;
  thumb: string | null; aspect: string | null; planned: string | null; due?: string | null; service: { name: string; color: string } | null;
  format?: string; deliverables?: Array<{ kind: DeliverableKind; done: boolean }>; assignee?: { name: string; avatar: string | null } | null;
  /** Board column (see lib/board columnOf); falls back to the stage. */
  column?: string; clientId?: string; movable?: boolean; href?: string;
}


const kindLabel: Record<string, string> = { video: "Vídeo", cover: "Capa", caption: "Legenda", image: "Arte", carousel: "Carrossel", other: "Material" };

const readyNote = (i: BoardItem) =>
  i.stage === "client_approval" ? "Na aprovação" : i.stage === "adjustments" ? "Em ajustes" : i.stage === "ready" ? "Pronto para publicar"
    : i.stage === "scheduled" ? "Agendado" : i.stage === "published" ? "Publicado" : "";

export function PipelineBoard({ items, canDelete, canPublish, canSubmit = false, create }: { items: BoardItem[]; canDelete: boolean; canPublish: boolean; canSubmit?: boolean; create?: NewPostOptions }) {
  const [dialog, setDialog] = useState<{ mode: "schedule" | "confirm"; item: BoardItem } | null>(null);
  const [removing, setRemoving] = useState<BoardItem | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const colOf = (i: BoardItem) => i.column ?? boardColumns.find((c) => c.stages.includes(i.stage))?.key ?? "script";

  function confirmDelete() {
    if (!removing?.clientId || pending) return;
    const { id, clientId } = removing;
    start(async () => {
      const result = await deleteClientPost(clientId, id);
      if (!result.ok) { toast.error(result.error); return; }
      setRemoving(null);
      toast.success("Post excluído.");
      router.refresh();
    });
  }

  /** Drag to a production column = change the post status; drop on "Pronto" = release to the client. */
  const onDrop = (to: string) => {
    const item = items.find((x) => x.id === drag);
    setDrag(null); setOver(null);
    if (item) move(item, to);
  };
  /** Same move, from drag and drop or from the "Mover" menu (touch screens have no drag). */
  const move = (item: BoardItem, to: string) => {
    if (colOf(item) === to) return;
    if (!item.movable || !item.clientId) { toast.info("Este conteúdo segue as etapas de tarefas: ele avança quando as tarefas são concluídas."); return; }
    if (colOf(item) === "ready") { toast.info("Este post já está com o cliente ou aprovado."); return; }
    start(async () => {
      const r = to === "ready"
        ? (canSubmit ? await submitPost(item.id, item.clientId!) : { ok: false, error: "Você não tem permissão para liberar posts ao cliente." })
        : await setPostStatus(item.id, item.clientId!, columnToWork[to]);
      if (r.ok) { toast.success(to === "ready" ? "Liberado para aprovação." : "Status atualizado."); router.refresh(); }
      else toast.error(r.error ?? "Não foi possível mover.");
    });
  };

  return (
    <>
      {/* Phones: swipe between stages; scroll each card list vertically under its header. */}
      <div role="region" aria-label="Pipeline de produção" tabIndex={0}
        className="relative grid sm:max-h-[max(38dvh,calc(100dvh-30rem))] grid-flow-col auto-cols-[100%] sm:auto-cols-[19rem] grid-rows-[max-content] snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden overscroll-x-contain sm:overflow-auto sm:pb-2 sm:snap-none">
        {boardColumns.map((col) => {
          const list = items.filter((i) => colOf(i) === col.key);
          return (
            <section key={col.key} aria-label={`${col.label}: ${list.length}`} aria-busy={pending}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(col.key); } }} onDragLeave={() => setOver(null)} onDrop={() => onDrop(col.key)}
              className={cn("flex min-w-0 snap-start max-sm:snap-always max-sm:max-h-[max(38dvh,calc(100dvh-30rem))] flex-col gap-3 rounded-xl transition-colors", over === col.key && drag && "bg-accent/10 ring-2 ring-accent-ink/40")}>
              <header className={cn(
                "sticky top-0 z-10 flex shrink-0 items-center justify-between rounded-xl border px-4 py-2.5",
                col.ready ? "border-accent-ink/30 bg-accent-soft text-accent-ink" : "border-border bg-surface text-fg",
              )}>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-extrabold uppercase leading-tight tracking-wide">{col.label}</h3>
                  <p className={cn("wrap-anywhere whitespace-normal text-xs", col.ready ? "text-accent-ink" : "text-muted")}>{col.hint}</p>
                </div>
                <span className="flex shrink-0 items-center gap-1.5">
                  {create && !col.ready && <NewPostButton options={create} stage={columnToWork[col.key]} iconOnly />}
                  <span className={cn("tabular flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold",
                    col.ready ? "border-accent-fg/60" : "border-accent-ink/70")}>{list.length}</span>
                </span>
              </header>

              <ul className="flex min-h-24 flex-col gap-3 max-sm:min-h-0 max-sm:overflow-y-auto max-sm:overscroll-y-contain">
                {list.map((i) => (
                  <li key={i.id} draggable={Boolean(i.movable)} onDragStart={() => setDrag(i.id)} onDragEnd={() => { setDrag(null); setOver(null); }}
                    className={cn("rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong", i.movable && "cursor-grab active:cursor-grabbing", drag === i.id && "opacity-50")}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="wrap-anywhere whitespace-normal rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold">{i.format ?? "Conteúdo"}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className="tabular text-xs text-muted">
                          {i.due ? "Prazo "+formatDate(i.due) : i.planned ? formatDate(i.planned) : "Sem previsão"}
                        </span>
                        {canDelete && i.clientId && (
                          <Button size="icon-sm" variant="ghost" disabled={pending}
                            title="Excluir post" aria-label={`Excluir post #${i.code} · ${i.title}`}
                            onClick={() => setRemoving(i)}><Trash2 /></Button>
                        )}
                        {i.movable && i.clientId && !col.ready && (
                          // Native picker: opens as the phone's own sheet and is never clipped by the scrolling board.
                          <label className="relative -mr-2 hidden size-9 items-center justify-center rounded-md text-muted pointer-coarse:inline-flex">
                            <ArrowRightLeft className="size-4" aria-hidden />
                            <select aria-label={`Mover ${i.title}`} value="" disabled={pending} className="absolute inset-0 cursor-pointer opacity-0"
                              onChange={(e) => { if (e.target.value) move(i, e.target.value); }}>
                              <option value="">Mover para…</option>
                              {boardColumns.filter((c) => c.key !== col.key && (!c.ready || canSubmit)).map((c) => (
                                <option key={c.key} value={c.key}>{c.ready ? "Pronto (liberar para o cliente)" : c.label}</option>
                              ))}
                            </select>
                          </label>
                        )}
                      </span>
                    </div>
                    <Link href={i.href ?? `/app/conteudos/${i.id}`} draggable={false} className="mt-3 block break-words text-base font-bold leading-snug tracking-tight hover:underline sm:text-[17px]">
                      {i.title}
                    </Link>

                    <p className="mt-1 text-xs text-muted">{[i.client, col.ready && readyNote(i)].filter(Boolean).join(" · ")}</p>
                    {(i.deliverables?.length ?? 0) > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Entregáveis">
                        {i.deliverables!.map((d, n) => (
                          <li key={`${d.kind}-${n}`} className={cn(
                            "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold",
                            d.done ? "bg-accent-soft text-accent-ink" : "border border-border bg-surface text-muted",
                          )}>
                            {d.done && <Check className="size-3" strokeWidth={3} aria-hidden />}
                            {kindLabel[d.kind] ?? d.kind}
                            <span className="sr-only">{d.done ? " (entregue)" : " (pendente)"}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
                      {i.assignee ? (
                        <span className="flex min-w-0 items-center gap-2 text-sm">
                          <Avatar name={i.assignee.name} src={i.assignee.avatar} size={28} className="border border-border bg-surface-2 font-bold text-fg" />
                          <span className="wrap-anywhere whitespace-normal">{i.assignee.name}</span>
                        </span>
                      ) : <span className="text-xs text-subtle">Sem responsável</span>}
                      {colOf(i) === "ready" && ["client_approval", "adjustments"].includes(i.stage) && <ApprovalBadge s={i.approval} />}
                    </div>

                    {(i.stage === "ready" || i.stage === "scheduled") && canPublish && (
                      <button type="button" className="mt-2 text-xs font-semibold text-accent-ink underline-offset-2 hover:underline"
                        onClick={() => setDialog({ mode: i.stage === "ready" ? "schedule" : "confirm", item: i })}>
                        {i.stage === "ready" ? "Registrar agendamento" : "Confirmar publicação"}
                      </button>
                    )}
                  </li>
                ))}
                {list.length === 0 && (
                  <li className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs text-subtle">
                    {col.ready ? "Posts liberados para o cliente aparecem aqui." : drag ? "Solte aqui" : <>Nenhum post nesta etapa.<br />
                      <span className="pointer-coarse:hidden">Arraste um card para cá{create ? " ou use o +" : ""}.</span>
                      <span className="hidden pointer-coarse:inline">Use o botão de mover no card{create ? " ou o +" : ""}.</span></>}
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
      {removing && <Dialog open title="Excluir post?" size="sm" onClose={() => { if (!pending) setRemoving(null); }}
        description={`#${removing.code} · ${removing.title}${removing.client ? " · " + removing.client : ""}`}
        footer={<><Button disabled={pending} onClick={() => setRemoving(null)}>Cancelar</Button>
          <Button variant="danger" disabled={pending} onClick={confirmDelete}>{pending ? "Excluindo…" : "Excluir post"}</Button></>}>
        <p className="text-sm text-muted">O post será removido do pipeline e dos links de aprovação. As tarefas em aberto deste post serão canceladas.</p>
      </Dialog>}
      {dialog && (
        <PublicationDialog mode={dialog.mode} onClose={() => setDialog(null)} defaults={{ at: dialog.item.planned }}
          content={{ id: dialog.item.id, label: `#${dialog.item.code} ${dialog.item.title}`, approved: dialog.item.approval === "approved" }} />
      )}
    </>
  );
}
