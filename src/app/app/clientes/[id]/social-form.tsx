"use client";
import { useActionState, type ReactNode } from "react";
import { manageSocialPage } from "./social-actions";

export function SocialForm({ client, children }: { client: string; children: ReactNode }) {
  const [message, action, pending] = useActionState(manageSocialPage.bind(null, client), "");
  return <form action={action} className="mt-3 text-sm">
    <fieldset disabled={pending} className="flex min-w-0 flex-wrap items-center gap-3 disabled:opacity-60">{children}</fieldset>
    <p role="status" className="mt-1 text-xs text-muted">{pending ? "Aguarde…" : message}</p>
  </form>;
}
