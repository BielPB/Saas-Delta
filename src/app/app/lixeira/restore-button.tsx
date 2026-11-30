"use client";
import { useTransition } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/overlay";
import { restorePost } from "./actions";

export function RestoreButton({ id, title }: { id: string; title: string }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  return <Button size="sm" disabled={pending} aria-label={`Restaurar ${title}`} onClick={() => start(async () => {
    const result = await restorePost(id);
    if (result.ok) toast.success(`“${title}” restaurado.`);
    else toast.error(result.error);
  })}><Undo2 />{pending ? "Restaurando…" : "Restaurar"}</Button>;
}
