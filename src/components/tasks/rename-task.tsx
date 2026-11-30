"use client";
import { useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { renameTask } from "@/app/app/tarefas/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Dialog, useToast } from "@/components/ui/overlay";

export function RenameTask({ id, title, post }: { id: string; title: string; post?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  function save() {
    if (!draft?.trim() || pending) return;
    start(async () => {
      const result = await renameTask(id, title, draft);
      if (!result.ok) { toast.error(result.error); return; }
      setDraft(null);
      toast.success("Título da tarefa atualizado.");
    });
  }
  return <>
    <Button variant="ghost" size="icon-sm" title="Editar título da tarefa" aria-label={`Editar título da tarefa ${title}`} onClick={() => setDraft(title)}><Pencil /></Button>
    {draft !== null && <Dialog open title="Editar título da tarefa" description={post} onClose={() => { if (!pending) setDraft(null); }}
      footer={<><Button disabled={pending} onClick={() => setDraft(null)}>Cancelar</Button><Button type="submit" form={`rename-${id}`} variant="primary" disabled={pending || !draft.trim() || draft.trim() === title}>{pending ? "Salvando…" : "Salvar"}</Button></>}>
      <form id={`rename-${id}`} onSubmit={e => { e.preventDefault(); save(); }}>
        <label className="block text-sm font-medium">Título da tarefa
          <Input className="mt-1" autoFocus required maxLength={200} disabled={pending} value={draft} onChange={e => setDraft(e.target.value)} />
        </label>
      </form>
    </Dialog>}
  </>;
}
