"use client";
import { useState, useTransition } from "react";
import { Check, ListChecks, ChevronDown, Loader2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/overlay";
import { profileFields, type OnboardingItem } from "@/lib/client-sheet";
import { cn } from "@/lib/utils";
import { saveOnboarding, saveProfile } from "./client-actions";

/** "Etapas de onboarding x/9": checklist chips under the client header. */
export function OnboardingBar({ clientId, items, canEdit }: { clientId: string; items: OnboardingItem[]; canEdit: boolean }) {
  const [list, setList] = useState(items);
  const [open, setOpen] = useState(items.some((i) => !i.done));
  const [adding, setAdding] = useState("");
  const [, start] = useTransition();
  const toast = useToast();
  const done = list.filter((i) => i.done).length;
  const persist = (next: OnboardingItem[]) => {
    setList(next);
    start(async () => { const r = await saveOnboarding(clientId, next); if (!r.ok) toast.error(r.error); });
  };

  return (
    <section aria-label="Onboarding do cliente" className="mb-5 rounded-xl border border-border bg-surface">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink"><ListChecks size={19} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Etapas de onboarding</span>
          <span className="block text-xs text-muted">{done} de {list.length} concluídas</span>
        </span>
        <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3 sm:w-36"><span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${list.length ? (done / list.length) * 100 : 0}%` }} /></span>
        <ChevronDown className={cn("ml-auto size-4 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3">
          {list.map((i) => (
            <span key={i.id} className={cn("group flex min-w-0 items-center rounded-lg border text-[13px] transition-colors", i.done ? "border-accent-ink/50 bg-accent-soft" : "border-border bg-surface-2/45")}>
              <button type="button" disabled={!canEdit} onClick={() => persist(list.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)))}
                aria-pressed={i.done} className={cn("flex min-h-10 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left wrap-anywhere", i.done ? "text-fg line-through decoration-muted" : "text-muted hover:text-fg")}>
                <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border", i.done ? "border-accent bg-accent text-accent-fg" : "border-border-strong")}>
                  {i.done && <Check className="size-2.5" strokeWidth={3} aria-hidden />}
                </span>
                {i.label}
              </button>
              {canEdit && (
                <button type="button" aria-label={`Remover ${i.label}`} onClick={() => persist(list.filter((x) => x.id !== i.id))}
                  className="mr-1 rounded p-2 text-muted opacity-0 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100"><X className="size-3" /></button>
              )}
            </span>
          ))}
          {canEdit && (
            <form className="inline-flex" onSubmit={(e) => { e.preventDefault(); const l = adding.trim(); if (!l) return; persist([...list, { id: crypto.randomUUID(), label: l, done: false }]); setAdding(""); }}>
              <div className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-dashed border-border-strong px-3 text-[13px] text-muted focus-within:border-fg">
                <Plus className="size-3" aria-hidden />
                <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Nova etapa" aria-label="Nova etapa de onboarding" className="min-w-0 flex-1 bg-transparent outline-none" />
                {adding.trim() && <button type="submit" className="rounded px-1.5 py-1 text-xs font-medium text-fg">Adicionar</button>}
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

/** "Ficha do cliente": the brand sheet. */
export function ProfileForm({ clientId, initial, canEdit }: { clientId: string; initial: Record<string, string>; canEdit: boolean }) {
  const [values, setValues] = useState(initial);
  const [pending, start] = useTransition();
  const toast = useToast();
  const dirty = profileFields.some((f) => (values[f.key] ?? "") !== (initial[f.key] ?? ""));
  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveProfile(clientId, values); if (r.ok) toast.success(r.message ?? "Salvo."); else toast.error(r.error); }); }}>
      <p className="text-[13px] text-muted">Tudo que a equipe precisa saber antes de produzir para este cliente. Preencha uma vez e mantenha atualizado.</p>
      {profileFields.map((f) => (
        <label key={f.key} className="block">
          <span className="text-[13px] font-semibold">{f.label}</span>
          {f.hint && <span className="mt-0.5 block text-xs text-muted">{f.hint}</span>}
          <Textarea className="mt-1.5" rows={f.rows ?? 3} disabled={!canEdit} value={values[f.key] ?? ""} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
        </label>
      ))}
      {canEdit && (
        <div className="sticky bottom-0 flex justify-end border-t border-border bg-bg/95 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur max-sm:[&>button]:w-full">
          <Button type="submit" variant="primary" disabled={pending || !dirty}>{pending && <Loader2 className="animate-spin" />} Salvar ficha</Button>
        </div>
      )}
    </form>
  );
}
