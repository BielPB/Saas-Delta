import { Building2, Clock3 } from "lucide-react";
import Link from "next/link";
import type { MemberRow, TaskRow } from "@/lib/data";
import { isTaskOverdue } from "@/lib/domain";
import { relative } from "@/lib/format";
import { Avatar, EmptyState } from "@/components/ui/primitives";
import { PriorityBadge, TaskStatusBadge } from "@/components/content/badges";
import { RenameTask } from "./rename-task";
import { TaskQuickActions } from "./task-actions";

export function TaskList({ tasks, members, empty, showAssignee = true, showAssigneeName, teamView = false, currentUser, canManage }: {
  tasks: TaskRow[];
  members: Map<string, MemberRow>;
  empty?: string;
  showAssignee?: boolean;
  /** Show the first name next to the avatar (lists that mix people). */
  showAssigneeName?: boolean;
  teamView?: boolean;
  currentUser: string;
  canManage: boolean;
}) {
  if (tasks.length === 0) return <EmptyState compact title={empty ?? "Nenhuma tarefa"} />;
  return (
    <ul className={teamView ? "grid gap-3 lg:grid-cols-2" : "divide-y divide-border"}>
      {tasks.map((t) => {
        const who = t.assignee_id ? members.get(t.assignee_id) : undefined;
        const mine = t.assignee_id === currentUser;
        const priority = ["high", "urgent"].includes(t.priority);
        // "Pendente" is implied by the Iniciar button; show the status only when it adds information.
        const status = t.status !== "pending" || !(mine || canManage) || isTaskOverdue(t);
        if (teamView) {
          const overdue = isTaskOverdue(t);
          return (
            <li key={t.id} className="flex min-w-0 flex-col rounded-xl border border-border bg-surface shadow-sm">
              <div className="flex flex-1 flex-col gap-2 px-4 pt-4 pb-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  {t.clients?.name && <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 wrap-anywhere"><Building2 size={14} className="shrink-0" aria-hidden />{t.clients.name}</span>}
                  <PriorityBadge p={t.priority} />
                  {status && <TaskStatusBadge t={t} />}
                </div>
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/app/tarefas/${t.id}`} className="min-w-0 wrap-anywhere text-base font-semibold leading-snug hover:underline">{t.title}</Link>
                  {(mine || canManage) && <RenameTask key={t.title} id={t.id} title={t.title} post={t.content_items ? `Post #${t.content_items.code} · ${t.content_items.title}` : undefined} />}
                </div>
                {t.content_items && <p className="wrap-anywhere text-xs text-muted">Post #{t.content_items.code} · {t.content_items.title}</p>}
                {t.due_at && <span className={`mt-auto inline-flex items-center gap-1.5 pt-1 text-xs ${overdue ? "text-[var(--tone-danger-fg)]" : "text-muted"}`}><Clock3 size={14} aria-hidden />Prazo {relative(t.due_at)}</span>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t border-border bg-surface-2/45 px-4 py-2">
                {showAssignee && <span className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted">{who ? <><Avatar name={who.full_name} src={who.avatar_url} size={26} /><span className="wrap-anywhere">{who.full_name}</span></> : "Sem responsável"}</span>}
                {(mine || canManage) && <TaskQuickActions task={{ id: t.id, status: t.status, kind: t.kind, hasDeliverable: Boolean(t.deliverable_id), contentId: t.content_id }} canManage={canManage} />}
              </div>
            </li>
          );
        }
        return (
          // Phones: title + actions on the first line, badges and person on a second line (they used to squeeze the title to nothing).
          <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:flex-nowrap">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <Link href={`/app/tarefas/${t.id}`} className="block wrap-anywhere whitespace-normal text-[13px] font-medium hover:underline pointer-coarse:text-sm">{t.title}</Link>
              </div>
              <p className="wrap-anywhere whitespace-normal text-xs text-muted">
                {[t.clients?.name, t.content_items ? `#${t.content_items.code}` : null, t.due_at ? `prazo ${relative(t.due_at)}` : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            {(priority || status || showAssignee) && (
              <div className="flex min-w-0 items-center gap-2 max-sm:order-last max-sm:w-full sm:contents">
                <PriorityBadge p={t.priority} />
                {status && <TaskStatusBadge t={t} />}
                {showAssignee && (who
                  ? <span className="flex shrink-0 items-center gap-1.5 max-sm:ml-auto"><Avatar name={who.full_name} src={who.avatar_url} size={22} />{showAssigneeName && <span className="w-20 wrap-anywhere whitespace-normal text-xs text-muted max-sm:w-auto">{who.full_name}</span>}</span>
                  : <span className="shrink-0 text-xs text-subtle max-sm:ml-auto">Sem responsável</span>)}
              </div>
            )}
            {(mine || canManage) && <TaskQuickActions task={{ id: t.id, status: t.status, kind: t.kind, hasDeliverable: Boolean(t.deliverable_id), contentId: t.content_id }} canManage={canManage} />}
          </li>
        );
      })}
    </ul>
  );
}
