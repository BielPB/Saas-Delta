"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, useToast } from "@/components/ui/overlay";
import { changePostsMonth, monthChoices, undoMonthCopy } from "./client-actions";

type Choice = {id:string; title:string};
const monthName = (ym:string) => new Date(ym.slice(0,7)+"-15T12:00:00Z").toLocaleDateString("pt-BR",{month:"long",year:"numeric",timeZone:"UTC"});

export function MonthOperation({clientId,ym,tab}: {clientId:string;ym:string;tab:string}) {
  const next = new Date(ym+"-01T12:00:00Z");
  next.setUTCMonth(next.getUTCMonth()+1);
  const nextMonth = next.toISOString().slice(0,7);
  const [choices,setChoices] = useState<Choice[]|null>(null);
  const [ids,setIds] = useState<string[]>([]);
  const target = nextMonth;
  const [batch,setBatch] = useState<string|null>(null);
  const [pending,start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const open = () => start(async () => {
    const r = await monthChoices(clientId,ym);
    if (!r.ok) { toast.error(r.error); return; }
    const rows = r.data ?? [];
    setChoices(rows);
    setIds(rows.map(p => p.id));
    setBatch(crypto.randomUUID());
  });
  const submit = () => start(async () => {
    const r = await changePostsMonth(clientId,ids,ym,target,batch);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(`${r.data} post(s) duplicados para ${monthName(target)}.`);
    setChoices(null);
    router.push(`/app/clientes/${clientId}?aba=${tab}&mes=${target}`,{scroll:false});
  });
  return <>
    <Button size="sm" disabled={pending} onClick={open}><Copy/>Duplicar mês</Button>
    {choices && <Dialog open size="md" onClose={() => { if (!pending) setChoices(null); }}
      title={`Duplicar para ${monthName(nextMonth)}`}
      description="Selecione os posts que deseja copiar. As cópias começam em Roteiro, com título, formato, subdivisão e briefing."
      footer={<><Button disabled={pending} onClick={() => setChoices(null)}>Cancelar</Button><Button variant="primary" disabled={pending || !ids.length || !target || target===ym} onClick={submit}>{pending ? "Salvando…" : "Duplicar"} ({ids.length})</Button></>}>
      {choices.length ? <><label className="flex items-center gap-2 py-2 text-sm font-semibold"><input type="checkbox" checked={ids.length===choices.length} onChange={e=>setIds(e.target.checked ? choices.map(p=>p.id) : [])}/>Selecionar todos</label>
        <ul className="max-h-[42dvh] overflow-y-auto divide-y divide-border">{choices.map(p=><li key={p.id}><label className="flex items-center gap-3 py-2 text-sm"><input type="checkbox" checked={ids.includes(p.id)} onChange={e=>setIds(prev=>e.target.checked ? [...prev,p.id] : prev.filter(id=>id!==p.id))}/>{p.title}</label></li>)}</ul></> : <p>Nenhum post neste mês.</p>}
    </Dialog>}
  </>;
}

type Batch = {id:string;source:string;target:string;created:string;count:number};
export function UndoCopies({clientId,batches}:{clientId:string;batches:Batch[]}) {
  const [batch,setBatch] = useState<Batch|null>(null);
  const [pending,start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return <>
    <Button size="sm" onClick={()=>setBatch(batches[0])}><Trash2/>Excluir duplicação</Button>
    {batch && <Dialog open title="Excluir duplicação?" onClose={()=>{if (!pending) setBatch(null);}}
      description="Esta ação exclui os posts criados pela duplicação escolhida, inclusive cópias editadas ou movidas depois. Os originais são preservados."
      footer={<><Button disabled={pending} onClick={()=>setBatch(null)}>Cancelar</Button><Button variant="danger" disabled={pending} onClick={()=>start(async()=>{
        const r=await undoMonthCopy(clientId,batch.id);
        if (!r.ok) {toast.error(r.error);return;}
        toast.success(`${r.data} cópia(s) excluída(s).`);setBatch(null);router.refresh();
      })}>Excluir cópias</Button></>}>
      <label className="block text-sm">Duplicação<select className="mt-1 w-full rounded-md border border-border bg-surface p-2" value={batch.id} onChange={e=>setBatch(batches.find(b=>b.id===e.target.value) ?? null)}>
        {batches.map(b=><option key={b.id} value={b.id}>{monthName(b.source)} → {monthName(b.target)} · {b.count} post(s) · {new Date(b.created).toLocaleString("pt-BR")}</option>)}
      </select></label>
    </Dialog>}
  </>;
}
