"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, KeyRound, Link2, Loader2, MessageCircle, MoreHorizontal, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Dialog, Menu, MenuItem, useToast } from "@/components/ui/overlay";
import { generateAccess, inviteLink, inviteMember, removeMember, sendMemberPasswordReset, setMemberTarget, setRoles, setStatus } from "./actions";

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

/** The one-time invite link, ready to go out by WhatsApp. */
function InviteLinkDialog({ link, workspaceName, onClose }: { link: string | null; workspaceName: string; onClose: () => void }) {
  const toast = useToast();
  const message = link ? `Oi! Você foi convidado para o Ninne CRM (${workspaceName}).\n\nAbra este link, clique em “Aceitar convite e entrar” e crie sua senha:\n${link}\n\nO link vale por 1 hora e só pode ser usado uma vez.` : "";
  return (
    <Dialog open={link !== null} onClose={onClose} size="sm" title="Envie o convite pelo WhatsApp"
      description="O link vale por 1 hora e só funciona uma vez. Gerar outro anula este.">
      {link && (
        <div className="space-y-3">
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer noopener"
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-sm font-semibold text-accent-fg hover:brightness-95">
            <MessageCircle className="size-4" aria-hidden /> Enviar no WhatsApp
          </a>
          <Button className="w-full" onClick={() => navigator.clipboard.writeText(message).then(() => toast.success("Mensagem copiada."))}><Copy /> Copiar mensagem</Button>
          <p className="text-xs text-muted">A pessoa abre o link, clica em “Aceitar convite e entrar”, cria a senha e já cai na agência. Se o link vencer, use “Link de convite” no menu … dela.</p>
        </div>
      )}
    </Dialog>
  );
}

export function InviteButton({ roles, canGrantOwner, workspaceName }: { roles: Role[]; canGrantOwner: boolean; workspaceName: string }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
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
            if (r.data?.url) setLink(r.data.url); else toast.success(r.message ?? "Convidado.");
          })}>{pending ? <Loader2 className="animate-spin" /> : <MessageCircle />} Gerar convite para WhatsApp</Button></>}>
        <div className="space-y-4">
          <label className="block text-[13px] font-medium">E-mail da pessoa (será o login dela)<Input className="mt-1.5" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
          <RolePicker roles={roles} value={sel} onChange={setSel} canGrantOwner={canGrantOwner} />
          <p className="text-xs text-muted">Colaboradores sem “ver todos os clientes” só enxergam os clientes em que forem alocados (aba Configurações de cada cliente).</p>
        </div>
      </Dialog>
      <InviteLinkDialog link={link} workspaceName={workspaceName} onClose={() => setLink(null)} />
    </>
  );
}

export function MemberRowActions({ self, member, roles, canGrantOwner, workspaceName }: { self: boolean; member: { id: string; name: string; roles: string[]; status: string }; roles: Role[]; canGrantOwner: boolean; workspaceName: string }) {
  const [edit, setEdit] = useState(false);
  const [sel, setSel] = useState(new Set(member.roles));
  const [access, setAccess] = useState<"confirm" | { email: string; password: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const makeLink = () => start(async () => {
    const r = await inviteLink(member.id);
    if (!r.ok) toast.error(r.error); else if (r.data?.url) setLink(r.data.url); else toast.success(r.message ?? "Feito.");
  });
  const invited = member.status === "invited";
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => start(async () => {
    const r = await fn(); if (r.ok) { toast.success(r.message ?? "Feito."); setEdit(false); router.refresh(); } else toast.error(r.error ?? "Erro.");
  });
  const generate = () => start(async () => {
    const r = await generateAccess(member.id);
    if (r.ok && r.data) setAccess(r.data); else { setAccess(null); if (!r.ok) toast.error(r.error); }
  });
  const loginUrl = typeof window === "undefined" ? "" : `${window.location.origin}/entrar`;
  const message = access && access !== "confirm"
    ? `Oi! Seu acesso ao Ninne CRM (${workspaceName}) está pronto.\n\nEntre em: ${loginUrl}\nE-mail: ${access.email}\nSenha provisória: ${access.password}\n\nDepois de entrar, troque a senha em Minha conta.`
    : "";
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
            {invited && <MenuItem onSelect={() => { close(); makeLink(); }}><Link2 /> Link de convite (WhatsApp)</MenuItem>}
            {invited && <MenuItem onSelect={() => { close(); setAccess("confirm"); }}><KeyRound /> Gerar acesso</MenuItem>}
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

      <InviteLinkDialog link={link} workspaceName={workspaceName} onClose={() => setLink(null)} />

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

      <Dialog open={access === "confirm"} onClose={() => setAccess(null)} size="sm" title={`Gerar acesso para ${member.name}?`}
        description="Alternativa ao link de convite: cria o login desta pessoa com uma senha provisória, para você mandar pelo WhatsApp."
        footer={<><Button onClick={() => setAccess(null)}>Cancelar</Button>
          <Button variant="primary" disabled={pending} onClick={generate}>{pending ? <Loader2 className="animate-spin" /> : <KeyRound />} Gerar acesso</Button></>}>
        <p className="text-sm text-muted">Ao entrar pela primeira vez, ela já cai na agência com as funções do convite. Se você gerar de novo, a senha anterior deixa de valer.</p>
      </Dialog>

      <Dialog open={access !== null && access !== "confirm"} onClose={() => setAccess(null)} size="sm" title="Acesso pronto"
        description="Mande agora: por segurança a senha não aparece de novo. Se perder, gere outra.">
        {access && access !== "confirm" && (
          <div className="space-y-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-md border border-border bg-surface-2 px-3 py-2.5 text-sm">
              <dt className="text-muted">Endereço</dt><dd className="break-all font-mono text-xs leading-5">{loginUrl}</dd>
              <dt className="text-muted">E-mail</dt><dd className="break-all">{access.email}</dd>
              <dt className="text-muted">Senha</dt><dd className="tabular font-mono font-semibold">{access.password}</dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button className="flex-1" onClick={() => navigator.clipboard.writeText(message).then(() => toast.success("Mensagem copiada."))}><Copy /> Copiar</Button>
              <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer noopener"
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-[13px] font-semibold text-accent-fg pointer-coarse:h-10">
                <MessageCircle className="size-4" aria-hidden /> Enviar no WhatsApp
              </a>
            </div>
            <p className="text-xs text-muted">Depois de entrar, a pessoa troca a senha em Minha conta.</p>
          </div>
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
