"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, CalendarDays, CircleCheck, MessagesSquare, RotateCcw } from "lucide-react";
import { DashboardDetails, MetricHeading } from "./dashboard-details";
import "./web3-bento.css";

interface DashboardProps {
  companyLogo?: string;
  companyName: string;
  clientId?: string;
  greeting: string;
  name: string;
  month: string;
  period: string;
  days: number[];
  previous: number[];
  elapsed: number;
  clients: { id: string; name: string; planned: number }[];
  activeClients: number;
  target: number;
  delivered: number;
  approved: number;
  planned: number;
  pendingContents: number;
  attentionBreakdown: { key:string; label:string; count:number }[];
  queues: { label:string; count:number | null; href:string }[];
}

// Midpoint Bézier segments from the reference keep the curve within adjacent data points.
function curve(points: [number, number][]) {
  return points.map(([x, y], i) => {
    if (!i) return `M ${x} ${y}`;
    const [px, py] = points[i - 1];
    const mid = (px + x) / 2;
    return `C ${mid} ${py}, ${mid} ${y}, ${x} ${y}`;
  }).join(" ");
}

function cumulative(days: number[]) {
  let total = 0;
  return days.map(n => (total += n));
}

function Trend({ days, previous, elapsed }: Pick<DashboardProps, "days" | "previous" | "elapsed">) {
  const [range, setRange] = useState(0);
  const [inspected, inspect] = useState<number | null>(null);
  const span = range || days.length;
  const current = cumulative(days.slice(0, Math.min(span, elapsed)));
  const prior = cumulative(previous.slice(0, span));
  const max = Math.max(1, ...current, ...prior);
  const points = (values: number[]): [number, number][] => values.map((n, i) => [4 + 492 * i / (span - 1), 160 - 150 * n / max]);
  const line = points(current);
  const last = line.at(-1);
  const comparison = points(prior);
  const active = inspected === null ? last : line[inspected] ?? comparison[inspected];
  const ticks = [...new Set([max, Math.round(max / 2), 0])];
  const tickY = (n: number) => 160 - 150 * n / max;
  const path = curve(line);
  return <section className="delta-bento-trend">
    <header><h2>Evolução das aprovações</h2><div className="delta-bento-pills" aria-label="Período do gráfico">
      {[7, 14, 0].map(n => <button type="button" className="df-press" key={n} onClick={() => { setRange(n); inspect(null); }} aria-pressed={range === n}>{n ? `1–${n}` : "Mês"}</button>)}
    </div></header>
    <div className="delta-bento-legend">
      <div><small>Mês selecionado</small><strong>{current.at(-1) ?? 0}</strong></div>
      <div><small>Mês anterior</small><strong>{prior.at(-1) ?? 0}</strong></div>
    </div>
    <div className="delta-trend-frame">
      <div className="delta-trend-scale" aria-hidden>{ticks.map(n => <span key={n} style={{ top: `${tickY(n) / 170 * 100}%` }}>{n}</span>)}</div>
      <div className="delta-trend-inspector" onPointerLeave={e => { if (e.pointerType === "mouse") inspect(null); }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) inspect(null); }}
        onKeyDown={e => { if (e.key === "Escape") inspect(null); }}><svg viewBox="0 0 500 170" preserveAspectRatio="none" className="delta-bento-plot" role="img" aria-label={`Aprovações acumuladas até o dia ${span}. Mês selecionado: ${current.at(-1) ?? 0}. Mês anterior: ${prior.at(-1) ?? 0}.`}>
      <defs><linearGradient id="delta-trend-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="var(--highlight)" stopOpacity=".35"/><stop offset="1" stopColor="var(--highlight)" stopOpacity=".02"/></linearGradient>
        <pattern id="delta-trend-stripes" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M1 0V5" stroke="var(--highlight)" strokeOpacity=".09"/></pattern>
      </defs>
      {ticks.map(n => <path key={n} d={`M4 ${tickY(n)}H496`} stroke="white" strokeOpacity=".09" strokeDasharray="2 6"/>)}
      {last && <path d={`${path} L${last[0]} 160 H4 Z`} fill="url(#delta-trend-fill)"/>}
      {last && <path d={`${path} L${last[0]} 160 H4 Z`} fill="url(#delta-trend-stripes)"/>}
      <path d={curve(comparison)} fill="none" stroke="#91a6a5" strokeDasharray="4 5" vectorEffect="non-scaling-stroke"/>
      <path d={path} fill="none" stroke="var(--highlight)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      {inspected !== null && active && <path d={`M${active[0]} 0V160 M4 ${active[1]}H496`} stroke="var(--highlight)" strokeOpacity=".5" strokeDasharray="3 5" vectorEffect="non-scaling-stroke"/>}
    </svg>
      {active && <span aria-hidden className="delta-trend-dot" style={{ left: `${active[0] / 5}%`, top: `${active[1] / 1.7}%` }} />}
      {inspected !== null && <div className="delta-trend-value" aria-hidden style={{ left: `clamp(4.5rem, ${(inspected / (span - 1)) * 100}%, calc(100% - 4.5rem))`,
        ...(active && active[1] < 75 ? { bottom: "8%" } : { top: "4%" }) }}>
        <b>Dia {inspected + 1}</b><span>Mês atual <strong>{current[inspected] ?? "—"}</strong></span>
        <span>Mês anterior <strong>{prior[inspected] ?? "—"}</strong></span>
      </div>}
      <div className="delta-trend-days">{Array.from({ length: span }, (_, i) => {
        const detail = `Dia ${i + 1} · Aprovações acumuladas. Mês selecionado: ${current[i] ?? "sem dados"}. Mês anterior: ${prior[i] ?? "sem dados"}.`;
        return <button key={i} type="button" aria-label={detail} onFocus={() => inspect(i)} onClick={() => inspect(i)}
          onPointerEnter={e => { if (e.pointerType === "mouse") inspect(i); }} />;
      })}</div>
    </div>
    </div>
    <div className="delta-bento-axis delta-trend-axis">{[1, Math.ceil(span / 2), span].map(d => <span key={d}>Dia {d}</span>)}</div>
  </section>;
}

export function Web3Bento(p: DashboardProps) {
  const colors = ["var(--highlight)", "#b59bd9", "#aeb4ca", "#777988"];
  const max = Math.max(1, ...p.days);
  const total = p.days.reduce((a,b) => a+b, 0);
  const goal = p.target ? Math.round(100 * p.delivered / p.target) : 0;
  const rate = p.planned ? Math.round(100 * p.approved / p.planned) : 0;
  const groups = p.clients.filter(c => c.planned > 0).slice(0, 3).map(c => ({ name: c.name, n: c.planned }));
  const other = p.planned - groups.reduce((sum,g) => sum + g.n, 0);
  if (other > 0) groups.push({ name: "Outros clientes", n: other });
  return <DashboardDetails key={p.period}>
    <section className="delta-bento-hero">
      <header><div>
        {p.companyLogo && (
          // eslint-disable-next-line @next/next/no-img-element -- private workspace image with a signed URL
          <img className="mb-3 h-10 max-w-full rounded-md bg-white object-contain px-2 py-1" src={p.companyLogo} alt={p.companyName} />
        )}
        <h1>{p.greeting}{p.name && <>{p.clientId ? " " : ", "}<em>{p.name}</em></>}</h1><small>Visão geral de {p.month.toLocaleLowerCase("pt-BR")}</small></div>
        <div className="delta-bento-hero-value"><small>Posts com ao menos uma entrega aprovada</small><strong>{total}</strong></div>
      </header>
      <div className="delta-bento-bars" role="group" aria-label="Aprovações por dia">
        {p.days.map((n,i) => {
          const detail = `${i + 1} de ${p.month.toLowerCase()} · ${i >= p.elapsed ? "Dia futuro" : n === 1 ? "1 post com entrega aprovada" : n + " posts com entrega aprovada"}`;
          return <button key={i} type="button" aria-label={detail} data-detail={detail}><span style={{height: n ? `${100*n/max}%` : 2, background: colors[0], opacity: n ? 1 : .3}}/></button>;
        })}
      </div><div className="delta-bento-axis"><span>01</span><span>Aprovações por dia</span><span>{p.days.length}</span></div>
    </section>
    <nav className="delta-queues" aria-label="Situação atual dos conteúdos">{p.queues.map((q,index) => {
      const Icon = [MessagesSquare, RotateCcw, CircleCheck, CalendarDays][index];
      return <Link key={q.href} href={q.href}><Icon size={18}/><span>{q.label}<strong>{q.count ?? "—"}</strong></span><ArrowUpRight size={14}/></Link>;
    })}</nav>
    <section className="delta-bento-clients"><MetricHeading detail={`${p.clients.filter(c => c.planned > 0).length} clientes com posts planejados em ${p.month.toLowerCase()}. A carteira destaca os maiores volumes do mês.`}>{p.clientId ? "Cliente selecionado" : "Carteira de clientes"}</MetricHeading>
      <div className="delta-bento-stack">{p.clients.length === 0 && <small>Nenhum cliente com produção no período.</small>}{p.clients.slice(0,3).map(c => <Link key={c.id} href={p.clientId ? `/app/clientes/${c.id}?aba=visao&mes=${p.period}` : `/app?mes=${p.period}&cliente=${c.id}`}><span>{c.name}<small>{c.planned} {c.planned === 1 ? "post planejado" : "posts planejados"}</small></span><ArrowUpRight size={15}/></Link>)}</div>
      <Link href={p.clientId ? `/app/clientes/${p.clientId}?aba=configuracoes` : "/app/clientes"} className="delta-bento-wallet"><small>{p.clientId ? "Configurações do cliente" : "Clientes ativos"}</small>{p.clientId ? <ArrowUpRight size={16}/> : <strong>{p.activeClients}</strong>}</Link>
    </section>
    <section className="delta-bento-gauge"><MetricHeading detail={`Dos ${p.planned} posts planejados, ${p.planned - p.approved} ainda aguardam aprovação completa.`}>Posts totalmente aprovados</MetricHeading>
      <svg viewBox="0 0 160 92" aria-hidden="true"><path d="M12 80a68 68 0 0 1 136 0" fill="none" stroke="#333" strokeWidth="10" strokeLinecap="round"/>
        {rate > 0 && <path d="M12 80a68 68 0 0 1 136 0" fill="none" pathLength="100" stroke="var(--highlight)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${rate} 100`}/>}
        <g transform={`rotate(${rate*1.8} 80 80)`}><path d="M80 80L28 80" stroke="#fafafa" strokeWidth="2.5"/><circle cx="80" cy="80" r="5" fill="#fafafa"/></g></svg>
      <strong>{p.planned ? rate+"%" : "—"}</strong><small>{p.approved} de {p.planned} planejados no mês</small>
    </section>
    <Trend days={p.days} previous={p.previous} elapsed={p.elapsed}/>
    <section className="delta-bento-mix"><MetricHeading detail={groups.length ? `${groups[0].name} tem o maior volume individual do mês, com ${groups[0].n} de ${p.planned} posts.` : "Nenhum cliente tem posts planejados neste mês."}>Produção por cliente</MetricHeading><strong>{p.planned} <small>posts</small></strong>
      <div className="delta-bento-segments">{groups.map((g,i) => {
        const detail = `${g.name} · ${g.n} de ${p.planned} posts planejados (${Math.round(100 * g.n / p.planned)}%).`;
        return <button key={i} type="button" aria-label={detail} data-detail={detail} style={{flex:g.n, background:colors[i]}}/>;
      })}</div>
      {groups.length ? <ul>{groups.map((g,i) => <li key={i}><i style={{background:colors[i]}}/><span>{g.name}</span><b>{g.n} <small>· {Math.round(100 * g.n / p.planned)}%</small></b></li>)}</ul> : <small>Nenhum post planejado neste mês.</small>}
    </section>
    <section className="delta-bento-goal"><MetricHeading detail="Cada aprovação conta até o limite da meta do respectivo cliente. Aprovações excedentes não compensam metas de outros clientes.">Meta do mês</MetricHeading><strong>{p.target ? goal+"%" : "—"}</strong>
      <p>{p.target ? `${p.delivered} de ${p.target} aprovações para a meta` : "Nenhuma meta definida."}</p>
      <div className="delta-bento-meter"><span style={{width:`${Math.min(goal,100)}%`}}/></div>
      {p.target > 0 && <dl className="delta-bento-goal-details">
        <div><dt>Meta total</dt><dd>{p.target}</dd></div>
        <div><dt>Faltam aprovar</dt><dd>{Math.max(0, p.target - p.delivered)}</dd></div>
      </dl>}
      <a href="#falta">{p.target ? "Ver metas por cliente" : "Consultar metas"} <ArrowUpRight size={16}/></a>
    </section>
    <section className="delta-bento-attention"><MetricHeading detail={p.attentionBreakdown.map(g => g.label+" · "+g.count).join(", ") || "Nenhum conteúdo pendente agora."}>Precisam de atenção agora</MetricHeading><strong>{p.pendingContents} <small>{p.pendingContents === 1 ? "conteúdo" : "conteúdos"}</small></strong>{p.attentionBreakdown.map(g => <a className="delta-attention-reason" key={g.key} href={`#atencao-${g.key}`}>{g.label}<b>{g.count}</b></a>)}<a href="#atencao">Ver pendências <ArrowUpRight size={15}/></a></section>
  </DashboardDetails>;
}
