"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, useToast } from "@/components/ui/overlay";
import { deleteBatch } from "./actions";

export function DeleteBatchButton({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  return (
    <>
      <Button size="icon-sm" variant="ghost" aria-label={`Excluir lote ${name}`} title="Excluir lote" onClick={() => setOpen(true)}><Trash2 /></Button>
      <Dialog open={open} onClose={() => { if (!pending) setOpen(false); }} size="sm" title="Excluir lote de aprovação?"
        description={`“${name}” sairá da lista e os links desse lote serão desativados. Os posts e as avaliações registradas serão preservados.`}
        footer={<>
          <Button disabled={pending} onClick={() => setOpen(false)}>Cancelar</Button>
          <Button variant="danger" disabled={pending} onClick={() => start(async () => {
            const result = await deleteBatch(id);
            if (!result.ok) { toast.error(result.error); return; }
            setOpen(false);
            toast.success("Lote excluído.");
            router.refresh();
          })}>{pending ? "Excluindo…" : "Excluir lote"}</Button>
        </>} />
    </>
  );
}
