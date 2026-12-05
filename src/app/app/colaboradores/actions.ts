"use server";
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

async function emailInvitation(email: string): Promise<ActionResult> {
  if (!serverEnv().serviceRoleKey) return fail("Convite registrado. Configure o serviço de envio ou peça à pessoa para criar conta com o e-mail convidado.");
  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
    redirectTo: `${await appOrigin()}/auth/callback?next=/redefinir-senha`,
  });
  if (error?.code === "email_exists" || error?.code === "user_already_exists") {
    return { ok: true, message: "Convite registrado. A pessoa pode entrar com a conta existente." };
  }
  if (error) return fail("Convite registrado. O envio do e-mail falhou. Use Reenviar convite no menu da pessoa.");
  return { ok: true, message: "Convite enviado ao e-mail da pessoa." };
}

export async function inviteMember(input: { email: string; roles: string[] }): Promise<ActionResult> {
  const ctx = await getContext();
  const parsed = invite.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const sb = await createClient();
  const { error } = await sb.rpc("invite_member", { p_ws: ctx.workspace.id, p_email: parsed.data.email, p_role_keys: parsed.data.roles });
  if (error) return fail(error);
  revalidatePath("/app/colaboradores");
  return emailInvitation(parsed.data.email);
}

export async function resendInvite(memberId: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx.can("members.manage") || !isUuid(memberId)) return fail("Convite indisponível.");
  const sb = await createClient();
  const { data: member } = await sb.from("workspace_members").select("invited_email")
    .eq("id", memberId).eq("workspace_id", ctx.workspace.id).eq("status", "invited").is("user_id", null).maybeSingle();
  if (!member?.invited_email) return fail("Este convite já foi aceito ou não existe mais.");
  return emailInvitation(member.invited_email);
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
