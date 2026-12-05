"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { KeyRound, Mail, Loader2, MoreHorizontal, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Dialog, Menu, MenuItem, useToast } from "@/components/ui/overlay";
import { resendInvite, inviteMember, removeMember, sendMemberPasswordReset, setMemberTarget, setRoles, setStatus } from "./actions";

type Role = { key: string; name: string; description: string };

function RolePicker({ roles, value, onChange, canGrantOwner }: { roles: Role[]; value: Set<string>; onChange: (s: Set<string>) => void; canGrantOwner: boolean }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-[13px] font-medium">Funções</legend>
      {roles.filter((r) => canGrantOwner || r.key !== "owner").map((r) => (
        <label key={r.key} className="flex items-start gap-2 rounded-md px-1 py-1 text-[13px] hover:bg-surface-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--fg)]" checked={value.has(r.key)}
            onChange={(e) => { const n = new Set(value); if (e.target.checked) n.add(r.key); else n.delete(r.key); onChange(n); }} />
          <span><span className="font-medium">{r.name}</span> <span className="text-muted">— {r.description}</span></span>
        </label>
      ))}
    </fieldset>
  );
}

export function InviteButton({ roles, canGrantOwner }: { roles: Role[]; canGrantOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [sel, setSel] = useState(new Set<string>());
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}><UserPlus /> Convidar</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Convidar colaborador"
        footer={<><Button onClick={() => setOpen(false)}>Cancelar</Button>
          <Button variant="primary" disabled={pending || !email || sel.size === 0} onClick={() => start(async () => {
            const r = await inviteMember({ email, roles: [...sel] });
            if (!r.ok) { toast.error(r.error); return; }
            setOpen(false); setEmail(""); setSel(new Set()); router.refresh();
            toast.success(r.message ?? "Convidado.");
          })}>{pending ? <Loader2 className="animate-spin" /> : <Mail />} Enviar convite por e-mail</Button></>}>
        <div className="space-y-4">
          <label className="block text-[13px] font-medium">E-mail da pessoa (será o login dela)<Input className="mt-1.5" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
          <RolePicker roles={roles} value={sel} onChange={setSel} canGrantOwner={canGrantOwner} />
          <p className="text-xs text-muted">Colaboradores sem “ver todos os clientes” só enxergam os clientes em que forem alocados (aba Configurações de cada cliente).</p>
        </div>
      </Dialog>
    </>
  );
}

export function MemberRowActions({ self, member, roles, canGrantOwner }: { self: boolean; member: { id: string; name: string; roles: string[]; status: string }; roles: Role[]; canGrantOwner: boolean }) {
  const [edit, setEdit] = useState(false);
  const [sel, setSel] = useState(new Set(member.roles));
  const [removing, setRemoving] = useState(false);
  const invited = member.status === "invited";
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => start(async () => {
    const r = await fn(); if (r.ok) { toast.success(r.message ?? "Feito."); setEdit(false); router.refresh(); } else toast.error(r.error ?? "Erro.");
  });
  return (
    <>
      <Menu label={`Ações para ${member.name}`} trigger={(p) => <Button size="icon-sm" variant="ghost" {...p}><MoreHorizontal /></Button>}>
        {(close) => (
          <>
            {canGrantOwner && !invited && <MenuItem disabled={pending} onSelect={() => {
              close();
              start(async () => {
                const result = await sendMemberPasswordReset(member.id);
                if (result.ok) toast.success(result.message ?? "E-mail enviado.");
                else toast.error(result.error);
              });
            }}><KeyRound /> Enviar redefinição de senha por e-mail</MenuItem>}
            {!self && <>
            {invited && <MenuItem onSelect={() => { close(); run(() => resendInvite(member.id)); }}><Mail /> Reenviar convite por e-mail</MenuItem>}
            <MenuItem onSelect={() => { close(); setEdit(true); }}>Alterar funções</MenuItem>
            {member.status === "active" && <MenuItem danger onSelect={() => { close(); run(() => setStatus(member.id, false)); }}>Desativar acesso</MenuItem>}
            {member.status === "disabled" && <MenuItem onSelect={() => { close(); run(() => setStatus(member.id, true)); }}>Reativar</MenuItem>}
            <MenuItem danger onSelect={() => { close(); setRemoving(true); }}><Trash2 /> {invited ? "Cancelar convite" : "Remover da equipe"}</MenuItem>
            </>}
          </>
        )}
      </Menu>
      <Dialog open={edit} onClose={() => setEdit(false)} title={`Funções de ${member.name}`}
        footer={<><Button onClick={() => setEdit(false)}>Cancelar</Button><Button variant="primary" disabled={pending || sel.size === 0} onClick={() => run(() => setRoles(member.id, [...sel]))}>Salvar</Button></>}>
        <RolePicker roles={roles} value={sel} onChange={setSel} canGrantOwner={canGrantOwner} />
      </Dialog>


      <Dialog open={removing} onClose={() => setRemoving(false)} size="sm" title={invited ? `Cancelar o convite de ${member.name}?` : `Remover ${member.name} da equipe?`}
        footer={<><Button onClick={() => setRemoving(false)}>Voltar</Button>
          <Button variant="danger" disabled={pending} onClick={() => start(async () => {
            const r = await removeMember(member.id);
            if (r.ok) { toast.success(r.message ?? "Removido."); setRemoving(false); router.refresh(); } else toast.error(r.error);
          })}>{pending ? <Loader2 className="animate-spin" /> : <Trash2 />} {invited ? "Cancelar convite" : "Remover"}</Button></>}>
        {invited ? (
          <p className="text-sm text-muted">O link do convite deixa de funcionar. Você pode convidar de novo quando quiser.</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>A pessoa perde o acesso ao workspace na hora.</li>
            <li>As tarefas abertas dela ficam <strong className="font-medium text-fg">sem responsável</strong>, para você redistribuir.</li>
            <li>O histórico (tarefas concluídas, comentários, aprovações) continua salvo.</li>
            <li>Se quiser só pausar o acesso, use “Desativar acesso”.</li>
          </ul>
        )}
      </Dialog>

    </>
  );
}

/** Monthly goal (approved posts) for the team ranking; saves on blur. */
export function MemberTargetInput({ userId, value }: { userId: string; value: number | null }) {
  const [v, setV] = useState(value === null ? "" : String(value));
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const save = () => {
    const next = v.trim() === "" ? null : Number(v);
    if (next === value) return;
    start(async () => {
      const r = await setMemberTarget(userId, next);
      if (r.ok) { toast.success(r.message ?? "Salvo."); router.refresh(); } else { toast.error(r.error); setV(value === null ? "" : String(value)); }
    });
  };
  return (
    <input type="number" min={0} max={1000} inputMode="numeric" value={v} disabled={pending} onChange={(e) => setV(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      placeholder="—" aria-label="Meta mensal de posts aprovados"
      className="tabular h-8 w-16 rounded-md border border-border bg-surface px-2 text-right text-[13px] pointer-coarse:h-10 sm:w-20" />
  );
}
