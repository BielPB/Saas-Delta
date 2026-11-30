"use client";

import { useRouter, useSearchParams } from "next/navigation";

export function ClientOverviewPicker({ clients, month, selected }: { clients: {id:string; name:string}[]; month:string; selected:string }) {
  const router = useRouter();
  const search = useSearchParams();
  return <select aria-label="Abrir painel de um cliente" value={selected} className="max-w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
    onChange={e => {
      const query = new URLSearchParams(search.toString());
      query.set("mes",month);
      if (e.target.value) query.set("cliente",e.target.value);
      else query.delete("cliente");
      router.push(`/app?${query}`, { scroll:false });
    }}>
    <option value="">Visão da agência · escolher cliente</option>
    {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
  </select>;
}
