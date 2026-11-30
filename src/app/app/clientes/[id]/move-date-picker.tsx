"use client";
import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Select } from "@/components/ui/form";

const months = Array.from({ length: 12 }, (_, i) => {
  const name = new Date(2026, i, 15).toLocaleString("pt-BR", { month: "long" });
  return name[0].toUpperCase() + name.slice(1);
});

export function MoveDatePicker({ month, day, onMonth, onDay }: {
  month: string; day: number | null; onMonth: (month: string) => void; onDay: (day: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  const [year, number] = month.split("-").map(Number);
  const first = new Date(year, number - 1, 1).getDay();
  const length = new Date(year, number, 0).getDate();
  function change(y: number, m: number) {
    onMonth(`${y}-${String(m).padStart(2, "0")}`);
    onDay(null);
  }
  const monthLabel = `${months[number - 1].toLowerCase()} de ${year}`;
  const value = day === null ? monthLabel : `${day} de ${monthLabel}`;
  return <div ref={container} className="relative flex max-w-full flex-wrap items-center gap-2"
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
    onKeyDown={e => { if (open && e.key === "Escape") { e.preventDefault(); close(); } }}>
    <label htmlFor={panelId + "-trigger"} className="text-sm">Mês de destino</label>
    <button id={panelId + "-trigger"} ref={trigger} type="button" aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen(!open)}
      className="inline-flex min-h-10 max-w-full items-center justify-between gap-4 rounded-md border border-border bg-surface px-3 text-sm hover:border-border-strong">
      {value}<CalendarDays size={17} aria-hidden className="shrink-0"/>
    </button>
    {open && <div id={panelId} className="w-full max-w-xs rounded-lg border border-border bg-surface p-3 shadow-lg sm:absolute sm:right-0 sm:top-full sm:z-20 sm:mt-1 sm:w-72">
    <div className="flex items-end gap-2">
      <label className="min-w-0 flex-1 text-xs font-medium">Mês de destino
        <Select className="mt-1" value={number} onChange={e => change(year, Number(e.target.value))}>
          {months.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
        </Select>
      </label>
      <div className="flex h-9 items-center gap-1 text-sm">
        <button type="button" className="grid size-8 place-items-center" aria-label="Ano anterior" disabled={year <= 1000} onClick={() => change(year - 1, number)}><ChevronLeft size={16}/></button>
        {year}
        <button type="button" className="grid size-8 place-items-center" aria-label="Próximo ano" disabled={year >= 9999} onClick={() => change(year + 1, number)}><ChevronRight size={16}/></button>
      </div>
    </div>
    <div role="group" aria-label={`Dia de destino em ${months[number - 1]} de ${year}`} className="mt-2 grid grid-cols-7 text-center">
      {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(name => <span key={name} className="py-1 text-xs text-muted">{name}</span>)}
      {Array.from({ length }, (_, i) => i + 1).map(d => <button type="button" key={d}
        style={d === 1 ? { gridColumnStart: first + 1 } : undefined} aria-pressed={d === day}
        aria-label={`${d} de ${months[number - 1]} de ${year}`} onClick={() => { onDay(d); close(); }}
        className="h-9 rounded-md text-sm hover:bg-surface-2 aria-pressed:bg-accent aria-pressed:text-accent-fg">{d}</button>)}
    </div>
    <label className="mt-2 flex items-center gap-2 border-t border-border pt-2 text-xs"><input type="radio" checked={day === null} onChange={() => onDay(null)}/>Manter o dia de cada post</label>
    </div>}
  </div>;
}
