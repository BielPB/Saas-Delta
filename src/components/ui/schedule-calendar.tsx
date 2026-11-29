"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface ScheduleDay {
  iso: string;
  month: string;
  label: string;
  count: number;
  events: ReactNode;
}

export function ScheduleCalendar({ days, failed, today }: { today: string; days: ScheduleDay[]; failed: boolean }) {
  const [selected, setSelected] = useState(() => Math.max(0, days.findIndex(d => d.iso === today)));
  const params = useSearchParams();
  const first = new Date(days[0].iso + "T00:00:00Z");
  function monthHref(offset: number) {
    const date = new Date(first);
    date.setUTCMonth(date.getUTCMonth() + offset);
    const query = new URLSearchParams(params.toString());
    query.set("mes", date.toISOString().slice(0, 7));
    return "?" + query;
  }
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  const day = days[selected];
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = { ArrowRight: (index + 1) % days.length, ArrowLeft: (index + days.length - 1) % days.length,
      ArrowUp: Math.max(0, index - 7), ArrowDown: Math.min(days.length - 1, index + 7), Home: 0, End: days.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
    buttons.current[next]?.focus();
  }

  return <section aria-label="Agenda" className="mx-auto mb-3 w-full rounded-[26px] bg-[#191919] p-1 pt-5 text-white shadow-lg">
    <header className="mb-4 flex items-center justify-between gap-2 px-4">
      <h2 className="text-base font-semibold capitalize">{day.month}</h2>
      <div className="flex items-center gap-1">
        <span className="mr-1 text-[11px] text-neutral-400">Google Agenda</span>
        <Link href={monthHref(-1)} prefetch={false} scroll={false} aria-label="Mês anterior" className="grid size-9 place-items-center rounded-full hover:bg-white/10"><ChevronLeft size={16}/></Link>
        <Link href={monthHref(1)} prefetch={false} scroll={false} aria-label="Próximo mês" className="grid size-9 place-items-center rounded-full hover:bg-white/10"><ChevronRight size={16}/></Link>
      </div>
    </header>
    <div aria-hidden className="mb-1 grid grid-cols-7 px-2 text-center text-xs text-neutral-300">
      {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(name => <span key={name}>{name}</span>)}
    </div>
    <div role="tablist" aria-label={day.month} className="grid grid-cols-7 px-2 pb-2">
      {days.map((d, i) => <button key={d.iso} ref={el => { buttons.current[i] = el; }} type="button"
        style={i === 0 ? {gridColumnStart: first.getUTCDay() + 1} : undefined} aria-current={d.iso === today ? "date" : undefined}
        role="tab" id={`${id}-day-${i}`} aria-controls={`${id}-events`} aria-selected={i === selected}
        aria-label={`${d.iso === today ? "Hoje, " : ""}${d.label}, ${d.count} compromissos`} tabIndex={i === selected ? 0 : -1}
        onKeyDown={e => navigate(e, i)} onClick={() => setSelected(i)}
        className="group flex min-w-0 flex-col items-center gap-1 rounded-xl text-xs focus-visible:outline-white">
        <span className="grid aspect-square w-full max-w-9 place-items-center rounded-full text-sm tabular-nums group-aria-[current=date]:ring-1 group-aria-[current=date]:ring-white/50 group-aria-selected:bg-gradient-to-b group-aria-selected:from-white group-aria-selected:to-neutral-200 group-aria-selected:font-semibold group-aria-selected:text-neutral-900">{Number(d.iso.slice(-2))}</span>
        <span aria-hidden className={`size-1 rounded-full ${d.count && selected !== i ? "bg-neutral-400" : "bg-transparent"}`}/>
      </button>)}
    </div>
    <div key={day.iso} role="tabpanel" id={`${id}-events`} aria-labelledby={`${id}-day-${selected}`} tabIndex={0}
      className="max-h-[186px] overflow-y-auto rounded-[21px] bg-white px-5 text-neutral-900 focus-visible:-outline-offset-4">
      {day.count ? <ul className="divide-y divide-neutral-200">{day.events}</ul> :
        <p className="grid min-h-12 place-items-center text-center text-sm text-neutral-600">{failed ? "Não foi possível carregar o Google Agenda." : "Nenhum compromisso neste dia."}</p>}
    </div>
  </section>;
}
