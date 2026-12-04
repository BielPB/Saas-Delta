"use server";
import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { sendRecoveryEmail } from "@/lib/password-recovery";
import { appOrigin } from "@/lib/origin";
import { fail, type ActionResult } from "@/lib/errors";
import { isUuid } from "@/lib/utils";

const invite = z.object({ email: z.string().trim().toLowerCase().email("E-mail inválido."), roles: z.array(z.string().regex(/^[a-z0-9_]{2,40}$/)).min(1, "Escolha ao menos uma função.") });

type InviteLink = { email: string; url: string | null };

/**
 * Invites are sent by WhatsApp, not e-mail: Supabase's built-in e-mail links are spent by whoever
 * opens them first (scanners, previews) and its templates can't be changed without custom SMTP.
 * The manager gets a one-time link to /auth/confirmar, which spends the token only when the
 * person clicks the button. url is null when the person already has an account in use.
 */
export async function inviteMember(input: { email: string; roles: string[] }): Promise<ActionResult<InviteLink>> {
  const ctx = await getContext();
  const parsed = invite.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const sb = await createClient();
  const { error } = await sb.rpc("invite_member", { p_ws: ctx.workspace.id, p_email: parsed.data.email, p_role_keys: parsed.data.roles });
  if (error) return fail(error);
  revalidatePath("/app/colaboradores");
  if (!serverEnv().serviceRoleKey) return { ok: true, message: "Convite registrado. A pessoa entra no workspace ao criar conta com este e-mail.", data: { email: parsed.data.email, url: null } };
  return makeInviteLink(parsed.data.email, ctx.workspace.name);
}

/** "Link de convite (WhatsApp)" again for someone still marked as invited (a new link cancels the old one). */
export async function inviteLink(memberId: string): Promise<ActionResult<InviteLink>> {
  const ctx = await getContext();
  if (!ctx.can("members.manage")) return fail("Você não tem permissão para gerenciar a equipe.");
  if (!isUuid(memberId)) return fail("Convite inválido.");
  if (!serverEnv().serviceRoleKey) return fail("Chave de administrador do Supabase não configurada no servidor.");
  const sb = await createClient();
  const { data: m } = await sb.from("workspace_members").select("status, user_id, invited_email")
    .eq("id", memberId).eq("workspace_id", ctx.workspace.id).maybeSingle();
  if (!m || m.status !== "invited" || m.user_id || !m.invited_email) return fail("Este convite já foi aceito ou não existe mais.");
  return makeInviteLink(String(m.invited_email).toLowerCase(), ctx.workspace.name);
}

export async function sendMemberPasswordReset(memberId: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx.roles.includes("owner")) return fail("Somente proprietários podem enviar a redefinição de senha.");
  if (!isUuid(memberId)) return fail("Colaborador inválido.");
  const sb = await createClient();
  const { data: member, error: lookupError } = await sb.from("workspace_members").select("user_id")
    .eq("workspace_id", ctx.workspace.id).eq("id", memberId).maybeSingle();
  if (lookupError) return fail("Não foi possível consultar o colaborador.");
  if (!member?.user_id) return fail("Colaborador sem conta vinculada a esta agência.");
  if (!serverEnv().serviceRoleKey) return fail("A consulta ao e-mail de acesso precisa ser configurada no servidor.");
  const { data, error } = await createAdminClient().auth.admin.getUserById(member.user_id);
  if (error || !data.user?.email) return fail("Não foi possível consultar o e-mail de acesso do colaborador.");
  const result = await sendRecoveryEmail(data.user.email);
  if (result.error?.status === 429) return fail("Muitos pedidos seguidos. Aguarde alguns minutos antes de reenviar.");
  if (result.error) return fail("Não foi possível enviar o e-mail de redefinição. Verifique o serviço de e-mail da agência.");
  return { ok: true, message: "Link de redefinição enviado ao e-mail cadastrado do colaborador." };
}

async function findAuthUser(email: string) {
  const admin = createAdminClient();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { error: true as const };
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u) return { user: u };
    if (data.users.length < 1000) break;
  }
  return { user: null };
}

/** New people get an "invite" link; accounts that exist but never signed in get a "recovery" one. Both end on "Definir nova senha". */
async function makeInviteLink(email: string, workspaceName: string): Promise<ActionResult<InviteLink>> {
  const found = await findAuthUser(email);
  if ("error" in found) return fail("Convite registrado, mas não foi possível gerar o link agora. Use “Link de convite” no menu … da pessoa.");
  if (found.user?.last_sign_in_at) {
    return { ok: true, message: "Esta pessoa já tem conta: ela verá o workspace no próximo login.", data: { email, url: null } };
  }
  const origin = await appOrigin();
  const type = found.user ? "recovery" : "invite";
  const { data, error } = await createAdminClient().auth.admin.generateLink(
    type === "invite"
      ? { type, email, options: { redirectTo: `${origin}/redefinir-senha`, data: { invited_to: workspaceName } } }
      : { type, email, options: { redirectTo: `${origin}/redefinir-senha` } });
  const token = data?.properties?.hashed_token;
  if (error || !token) return fail("Convite registrado, mas não foi possível gerar o link agora. Use “Link de convite” no menu … da pessoa.");
  return { ok: true, message: "Link de convite pronto.", data: { email, url: `${origin}/auth/confirmar?token_hash=${encodeURIComponent(token)}&type=${type}` } };
}

/** Readable temporary password, e.g. "k7m3-p9x2-h4tq" (no 0/o/1/l/i to avoid typos). */
function tempPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("")).join("-");
}

/**
 * "Gerar acesso": while e-mail is not configured, the manager creates the invited person's login
 * with a temporary password and sends it by WhatsApp. On first sign-in the invite is accepted
 * (accept_pending_invites). Never touches an account that has already signed in: that would let
 * a manager take over someone's real account.
 */
export async function generateAccess(memberId: string): Promise<ActionResult<{ email: string; password: string }>> {
  const ctx = await getContext();
  if (!ctx.can("members.manage")) return fail("Você não tem permissão para gerenciar a equipe.");
  if (!isUuid(memberId)) return fail("Convite inválido.");
  if (!serverEnv().serviceRoleKey) return fail("Chave de administrador do Supabase não configurada no servidor.");

  // The invite is read with the manager's own session (RLS), scoped to this workspace.
  const sb = await createClient();
  const { data: m } = await sb.from("workspace_members").select("id, status, user_id, invited_email")
    .eq("id", memberId).eq("workspace_id", ctx.workspace.id).maybeSingle();
  if (!m || m.status !== "invited" || m.user_id || !m.invited_email) return fail("Este convite já foi aceito ou não existe mais.");
  const email = String(m.invited_email).toLowerCase();

  const admin = createAdminClient();
  const found = await findAuthUser(email);
  if ("error" in found) return fail("Não foi possível consultar as contas. Tente de novo.");
  const existing = found.user ?? undefined;
  if (existing?.last_sign_in_at) {
    return fail("Esta pessoa já tem conta e já entrou no sistema: ela deve usar a senha dela (ou “Esqueci minha senha”).");
  }

  const password = tempPassword();
  const { error } = existing
    ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return fail("Não foi possível gerar o acesso. Tente de novo.");
  return { ok: true, message: "Acesso gerado.", data: { email, password } };
}

export async function setRoles(memberId: string, roles: string[]): Promise<ActionResult> {
  const ctx = await getContext();
  const sb = await createClient();
  const { error } = await sb.rpc("set_member_roles", { p_ws: ctx.workspace.id, p_member: memberId, p_role_keys: roles });
  if (error) return fail(error);
  revalidatePath("/app/colaboradores");
  return { ok: true, message: "Funções atualizadas." };
}

export async function setStatus(memberId: string, active: boolean): Promise<ActionResult> {
  const ctx = await getContext();
  const sb = await createClient();
  const { error } = await sb.rpc("set_member_status", { p_ws: ctx.workspace.id, p_member: memberId, p_active: active });
  if (error) return fail(error);
  revalidatePath("/app/colaboradores");
  return { ok: true, message: active ? "Colaborador reativado." : "Colaborador desativado. O acesso foi bloqueado." };
}

export async function removeMember(memberId: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(memberId)) return fail("Pessoa inválida.");
  const sb = await createClient();
  const { error } = await sb.rpc("remove_member", { p_ws: ctx.workspace.id, p_member: memberId });
  if (error) return fail(error);
  revalidatePath("/app/colaboradores");
  revalidatePath("/app", "layout");
  return { ok: true, message: "Removido da equipe." };
}

export async function setMemberTarget(userId: string, target: number | null): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(userId)) return fail("Pessoa inválida.");
  if (target !== null && (!Number.isInteger(target) || target < 0 || target > 1000)) return fail("Use um número entre 0 e 1000.");
  const sb = await createClient();
  const { error } = await sb.rpc("set_member_target", { p_ws: ctx.workspace.id, p_user: userId, p_target: target });
  if (error) return fail(error);
  revalidatePath("/app/colaboradores");
  revalidatePath("/app");
  return { ok: true, message: "Meta atualizada." };
}
