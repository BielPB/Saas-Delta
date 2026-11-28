"use client";

import { useRouter } from "next/navigation";

export function ClientOverviewPicker({ clients, month }: { clients: {id:string; name:string}[]; month:string }) {
  const router = useRouter();
  return <select aria-label="Abrir painel de um cliente" value="" className="max-w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
    onChange={e => router.push(`/app/clientes/${e.target.value}?aba=visao&mes=${month}`)}>
    <option value="">Visão da agência · escolher cliente</option>
    {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
  </select>;
}
