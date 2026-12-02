"use server";
import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, type ActionResult } from "@/lib/errors";
import { fromLocalInput } from "@/lib/format";
import { isUuid } from "@/lib/utils";
import { isWorkStatus, type WorkStatus } from "@/lib/post-status";
import { appOrigin } from "@/lib/origin";
import { postBlockers } from "@/lib/data";

const refresh = (clientId?: string, contentId?: string) => {
  if (clientId) revalidatePath(`/app/clientes/${clientId}`);
  if (contentId) revalidatePath(`/app/conteudos/${contentId}`);
  revalidatePath("/app/pipeline");
};

/** Quick create from the client grid: no task template (simple workflow), only the format's deliverables. */
export async function createPost(input: { clientId: string; formatId: string; title: string; plannedAt?: string | null; serviceId?: string | null; stage?: WorkStatus; slides?: string[]; driveSlides?: Array<{id:string; name:string}> }): Promise<ActionResult<{ id: string }>> {
  const ctx = await getContext();
  if (!isUuid(input.clientId) || !isUuid(input.formatId)) return fail("Escolha o formato.");
  const title = input.title.trim().slice(0, 200);
  if (!title) return fail("Dê um título ao post.");
  const sb = await createClient();
  const fields = {

      service_id: input.serviceId && isUuid(input.serviceId) ? input.serviceId : "",
      planned_publish_at: input.plannedAt ? fromLocalInput(input.plannedAt, ctx.workspace.timezone) : null,
  };
  const args = { p_ws:ctx.workspace.id, p_client:input.clientId, p_format:input.formatId, p_title:title, p_fields:fields };
  const { data, error } = input.slides?.length || input.driveSlides?.length
    ? await sb.rpc("create_carousel_post", { ...args, p_assets:input.slides ?? [], p_drive:input.driveSlides ?? [] })
    : await sb.rpc("create_content", { ...args, p_assignees:{} });
  if (error?.code === "PGRST202") return fail("Aplique a atualização de carrosséis no Supabase antes de criar o post.");
  if (error) return fail(error);
  if (input.stage && input.stage !== "script" && isWorkStatus(input.stage)) {
    await sb.rpc("set_work_status", { p_content: data as string, p_status: input.stage }); // starts directly in Gravação, Edição…
  }
  refresh(input.clientId);
  return { ok: true, data: { id: data as string }, message: "Post criado." };
}

export async function setPostStatus(contentId: string, clientId: string, status: WorkStatus): Promise<ActionResult> {
  if (!isWorkStatus(status)) return fail("Status inválido.");
  await getContext();
  if (!isUuid(contentId)) return fail("Post inválido.");
  const sb = await createClient();
  const { error } = await sb.rpc("set_work_status", { p_content: contentId, p_status: status });
  if (error) return fail(error);
  refresh(clientId, contentId);
  return { ok: true, message: "Status atualizado." };
}

export async function submitPost(contentId: string, clientId: string): Promise<ActionResult> {
  await getContext();
  if (!isUuid(contentId)) return fail("Post inválido.");
  const sb = await createClient();
  const { error } = await sb.rpc("submit_for_approval", { p_content: contentId });
  if (error) return fail(error);
  refresh(clientId, contentId);
  return { ok: true, message: "Liberado para aprovação. Inclua o post num link de aprovação para o cliente ver." };
}

export async function setEditor(contentId: string, clientId: string, userId: string | null): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(contentId) || (userId !== null && !isUuid(userId))) return fail("Seleção inválida.");
  const sb = await createClient();
  const { error } = await sb.from("content_items").update({ editor_id: userId }).eq("id", contentId).eq("workspace_id", ctx.workspace.id);
  if (error) return fail(error);
  refresh(clientId, contentId);
  return { ok: true, message: "Editor atualizado." };
}

type Sb = Awaited<ReturnType<typeof createClient>>;

/**
 * Releases every post whose files are all in (same rule as the side panel) and returns the ones
 * the client can answer now, or a message saying why none of them can go.
 */
async function releaseForClient(sb: Sb, ids: string[]): Promise<{ ready: string[] } | { error: string }> {
  const readiness = async () => {
    const { data } = await sb.from("deliverables")
      .select("content_id, required, client_facing, current_version_id, deliverable_versions!deliverables_current_version_fk(released_at)")
      .in("content_id", ids);
    const by = new Map<string, { missing: boolean; unreleased: boolean }>();
    for (const d of (data ?? []) as unknown as Array<{ content_id: string; required: boolean; client_facing: boolean; current_version_id: string | null; deliverable_versions: { released_at: string | null } | null }>) {
      const e = by.get(d.content_id) ?? { missing: false, unreleased: false };
      if (d.required && !d.current_version_id) e.missing = true;
      if (d.required && d.client_facing && d.current_version_id && !d.deliverable_versions?.released_at) e.unreleased = true;
      by.set(d.content_id, e);
    }
    return by;
  };

  const before = await readiness();
  for (const id of ids) {
    const r = before.get(id);
    if (r && !r.missing && r.unreleased) await sb.rpc("submit_for_approval", { p_content: id }); // failures leave it out of the link
  }
  const after = await readiness();
  const { data: states } = await sb.from("content_items").select("id, approval_status, publication_status").in("id", ids);
  const ready = ids.filter((id) => {
    const r = after.get(id);
    const st = (states ?? []).find((s) => s.id === id) as { approval_status: string; publication_status: string } | undefined;
    return r && !r.missing && !r.unreleased && st && st.approval_status !== "approved" && !["published", "cancelled"].includes(st.publication_status);
  });
  if (!ready.length) {
    const blockers = await postBlockers(ids);
    const { data: titles } = await sb.from("content_items").select("id, code, title").in("id", ids);
    const reasons = ids.flatMap((id) => {
      const b = blockers.get(id);
      const t = (titles ?? []).find((x) => x.id === id) as { code: number; title: string } | undefined;
      if (!b || !t) return [];
      const parts = [b.adjust.length ? `falta a nova versão de ${b.adjust.join(" e ")} (ajuste pedido pelo cliente)` : "", b.missing.length ? `falta enviar ${b.missing.join(" e ")}` : ""].filter(Boolean);
      return parts.length ? [`#${t.code} ${t.title.replace(/[_:]/g, " ")} — ${parts.join("; ").replace(/[_:]/g, " ")}`] : [];
    });
    return { error: reasons.length ? `Nada foi enviado. ${reasons.slice(0, 3).join(". ")}.` : "Nenhum post está pronto para o cliente." };
  }

  return { ready };
}

/**
 * "Enviar para aprovação" of the month's feed: releases every post whose files are all in
 * (same rule as the side panel), then creates one approval link with the posts ready for the client.
 */
export async function sendFeedForApproval(clientId: string, ym: string, contentIds: string[]): Promise<ActionResult<{ url: string | null; existing: boolean; pin: string | null; sent: number; skipped: number }>> {
  const ctx = await getContext();
  if (!isUuid(clientId) || !/^\d{4}-\d{2}$/.test(ym)) return fail("Seleção inválida.");
  const ids = [...new Set(contentIds.filter(isUuid))].slice(0, 200);
  if (!ids.length) return fail("Nenhum post neste mês.");
  const sb = await createClient();

  const prep = await releaseForClient(sb, ids);
  if ("error" in prep) return fail(prep.error);
  const ready = prep.ready;

  const { data: res, error: e } = await sb.rpc("send_month_feed", { p_ws: ctx.workspace.id, p_client: clientId, p_month: `${ym}-01`, p_content_ids: ready });
  if (e) return fail(e);
  const out = res as { existing: boolean; added: number; token?: string; pin?: string | null };
  await sb.rpc("reflow_feed", { p_ws: ctx.workspace.id, p_client: clientId, p_month: `${ym}-01` }); // link follows the feed order
  refresh(clientId);
  return { ok: true, data: {
    url: out.token ? `${await appOrigin()}/aprovacao/${out.token}` : null, existing: out.existing, pin: out.pin ?? null,
    sent: out.existing ? out.added : ready.length, skipped: ids.length - ready.length,
  } };
}

/** Custom order of the month's feed preview (ids from top-left); the month's link follows it. */
export async function reorderFeed(clientId: string, ym: string, ids: string[]): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(clientId) || !/^\d{4}-\d{2}$/.test(ym)) return fail("Seleção inválida.");
  const sb = await createClient();
  const { error } = await sb.rpc("reorder_feed", { p_ws: ctx.workspace.id, p_client: clientId, p_month: `${ym}-01`, p_ids: ids.filter(isUuid).slice(0, 300) });
  if (error) return fail(error);
  refresh(clientId);
  return { ok: true };
}

export async function resetFeedOrder(clientId: string, ym: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(clientId) || !/^\d{4}-\d{2}$/.test(ym)) return fail("Seleção inválida.");
  const sb = await createClient();
  const { error } = await sb.rpc("reset_feed_order", { p_ws: ctx.workspace.id, p_client: clientId, p_month: `${ym}-01` });
  if (error) return fail(error);
  refresh(clientId);
  return { ok: true, message: "Ordem por data de publicação." };
}

/**
 * "Link dos vídeos": one approval link with only the month's videos, which the portal opens as a
 * list (every video on one screen, approve or ask for changes right below each one). It is a
 * separate link from the month's feed link and never merges into it.
 */
export async function sendVideosForApproval(clientId: string, ym: string, contentIds: string[]): Promise<ActionResult<{ url: string; pin: string | null; sent: number; skipped: number }>> {
  const ctx = await getContext();
  if (!isUuid(clientId) || !/^\d{4}-\d{2}$/.test(ym)) return fail("Seleção inválida.");
  const ids = [...new Set(contentIds.filter(isUuid))].slice(0, 200);
  if (!ids.length) return fail("Nenhum vídeo neste mês.");
  const sb = await createClient();
  const { data: client } = await sb.from("clients").select("is_sensitive").eq("id", clientId).eq("workspace_id", ctx.workspace.id).maybeSingle();
  if (!client) return fail("Cliente não encontrado.");

  const [y, m] = ym.split("-").map(Number);
  const sensitive = Boolean(client.is_sensitive);
  const day = 86_400_000;
  const expires = sensitive ? Date.now() + 30 * day : Math.max(Date.now() + 15 * day, Date.UTC(y, m + 1, 1)); // two months after the month starts
  const create = (pin: string | null) => sb.rpc("create_video_link", {
    p_ws: ctx.workspace.id, p_client: clientId, p_month: `${ym}-01`,
    p_ids: ids, p_expires: new Date(expires).toISOString(), p_pin: pin,
  });
  let pin: string | null = null;
  let { data, error } = await create(null);
  if (error && /pin_required/i.test(error.message)) {
    pin = String(randomInt(10000)).padStart(4, "0"); // client or workspace requires a PIN
    ({ data, error } = await create(pin));
  }
  if (error) {
    if (["PGRST202", "42883", "42P01", "42703"].includes(error.code)) {
      return fail("A geração de links de vídeo precisa da atualização de links de aprovação no Supabase.");
    }
    if (error.message.includes("no_reviewed_videos")) return fail("Nenhum vídeo deste mês está revisado e liberado para aprovação.");
    console.error("create_video_link", { code: error.code });
    return fail(error);
  }
  const r = data as { token: string; sent: number };
  refresh(clientId);
  return { ok: true, data: { url: `${await appOrigin()}/aprovacao/${r.token}`, pin, sent: r.sent, skipped: ids.length - r.sent } };
}

export async function deleteClientPost(clientId: string, postId: string): Promise<ActionResult> {
  const ctx = await getContext();
  if (!ctx.can("contents.delete")) return fail("Você não tem permissão para excluir posts.");
  const sb = await createClient();
  const {error} = await sb.rpc("delete_client_post", {p_ws:ctx.workspace.id,p_client:clientId,p_post:postId});
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883" || error.code === "42703") {
      return fail("A exclusão precisa da atualização do banco de dados. Peça à administração para aplicar a migração de exclusão de posts no Supabase.");
    }
    console.error("delete_client_post", { code: error.code, message: error.message });
    return fail(error);
  }
  revalidatePath("/app","layout");
  return {ok:true};
}
