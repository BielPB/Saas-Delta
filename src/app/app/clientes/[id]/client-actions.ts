"use server";
import { revalidatePath } from "next/cache";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fail, friendlyError, type ActionResult } from "@/lib/errors";
import { isUuid } from "@/lib/utils";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import { onboardingOf, profileFields, type OnboardingItem } from "@/lib/client-sheet";

export async function saveOnboarding(clientId: string, items: OnboardingItem[]): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(clientId)) return fail("Cliente inválido.");
  const list = onboardingOf(items.slice(0, 30));
  const sb = await createClient();
  const { error } = await sb.from("clients").update({ onboarding: list }).eq("id", clientId).eq("workspace_id", ctx.workspace.id);
  if (error) return fail(error);
  revalidatePath(`/app/clientes/${clientId}`);
  return { ok: true };
}

export async function saveProfile(clientId: string, values: Record<string, string>): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(clientId)) return fail("Cliente inválido.");
  const profile = Object.fromEntries(profileFields.map((f) => [f.key, String(values[f.key] ?? "").slice(0, 5000)]));
  const sb = await createClient();
  const { error } = await sb.from("clients").update({ profile }).eq("id", clientId).eq("workspace_id", ctx.workspace.id);
  if (error) return fail(error);
  revalidatePath(`/app/clientes/${clientId}`);
  return { ok: true, message: "Ficha salva." };
}

const validMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

export async function monthChoices(clientId: string, ym: string): Promise<ActionResult<{id:string; title:string}[]>> {
  const ctx = await getContext();
  if (!isUuid(clientId) || !validMonth(ym)) return fail("Mês inválido.");
  const sb = await createClient();
  const start = new Date(ym+"-01T00:00:00Z");
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth()+1);
  const rows: {id:string; title:string}[] = [];
  for (let offset = 0; ; offset += 500) {
    const {data,error} = await sb.from("content_items").select("id,title").eq("workspace_id",ctx.workspace.id)
      .eq("client_id",clientId).is("archived_at",null).neq("publication_status","cancelled")
      .or(`and(planned_publish_at.gte.${start.toISOString()},planned_publish_at.lt.${end.toISOString()}),and(planned_publish_at.is.null,created_at.gte.${start.toISOString()},created_at.lt.${end.toISOString()})`)
      .order("code").range(offset,offset+499);
    if (error) return fail(error);
    rows.push(...data);
    if (data.length < 500) return {ok:true,data:rows};
  }
}

// Reuse calendar scheduling for explicit dates and installations without the monthly RPC.
async function moveWithCalendar(sb: Awaited<ReturnType<typeof createClient>>, workspaceId: string,
  clientId: string, ids: string[], source: string, target: string, canSchedule: boolean, day: number | null = null, timezone?: string): Promise<ActionResult<number>> {
  const moves: Array<{ id: string; at: string; title: string }> = [];
  const lastDay = new Date(target + "-01T00:00:00Z");
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  for (let offset = 0; offset < ids.length; offset += 100) {
    const chunk = ids.slice(offset, offset + 100);
    const { data, error } = await sb.from("content_items")
      .select("id,title,planned_publish_at,created_at,publication_status")
      .eq("workspace_id", workspaceId).eq("client_id", clientId).is("archived_at", null).in("id", chunk);
    if (error) return fail(error);
    if (data.length !== chunk.length) return fail("A seleção mudou. Atualize a grade e selecione os posts novamente.");
    for (const post of data) {
      const at = new Date(post.planned_publish_at ?? post.created_at);
      if (at.toISOString().slice(0, 7) !== source) return fail("Um dos posts já mudou de mês. Atualize a grade.");
      if (["published", "cancelled"].includes(post.publication_status)) return fail(`“${post.title}” já foi publicado ou cancelado. Remova-o da seleção.`);
      if (post.publication_status === "scheduled" && !canSchedule) return fail("Você precisa de permissão para reagendar os posts agendados desta seleção.");
      if (day !== null) {
        const time = toLocalInput(at.toISOString(), timezone).slice(11);
        const planned = fromLocalInput(`${target}-${String(day).padStart(2, "0")}T${time}`, timezone);
        if (!planned) return fail("Data de destino inválida.");
        moves.push({ id: post.id, at: planned, title: post.title });
        continue;
      }
      at.setUTCFullYear(lastDay.getUTCFullYear(), lastDay.getUTCMonth(), Math.min(lastDay.getUTCDate(), at.getUTCDate()));
      moves.push({ id: post.id, at: at.toISOString(), title: post.title });
    }
  }
  let moved = 0;
  for (const post of moves) {
    const { error } = await sb.rpc("move_publication", { p_content: post.id, p_at: post.at });
    if (error) {
      revalidatePath("/app", "layout");
      return fail(`${moved} de ${ids.length} movidos. Falha em “${post.title}”. ${friendlyError(error)}`);
    }
    moved++;
  }
  return { ok: true, data: moved };
}

export async function changePostsMonth(clientId:string, ids:string[], source:string, target:string, batch:string|null, day:number|null = null): Promise<ActionResult<number>> {
  const ctx = await getContext();
  if (!ctx.can("contents.manage")) return fail("Você não tem permissão para alterar o mês dos posts.");
  if (!isUuid(clientId) || !validMonth(source) || !validMonth(target) || (source === target && day === null) || !ids.length || !ids.every(isUuid)) return fail("Confira o mês e a seleção.");
  const sb = await createClient();
  if (day !== null) {
    const end = new Date(target + "-01T12:00:00Z");
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    if (batch !== null || !Number.isInteger(day) || day < 1 || day > end.getUTCDate()) return fail("Escolha um dia válido no calendário.");
    const result = await moveWithCalendar(sb, ctx.workspace.id, clientId, ids, source, target, ctx.can("publications.manage"), day, ctx.workspace.timezone);
    if (result.ok) revalidatePath("/app", "layout");
    return result;
  }
  const {data,error} = await sb.rpc("change_posts_month",{p_ws:ctx.workspace.id,p_client:clientId,p_ids:ids,p_source:source+"-01",p_target:target+"-01",p_batch:batch});
  if (error?.code === "PGRST202" || (error?.code === "42703" && error.message.includes("deleted_at"))) {
    if (batch !== null) return fail("A duplicação depende da atualização do planejamento mensal no Supabase.");
    const result = await moveWithCalendar(sb, ctx.workspace.id, clientId, ids, source, target, ctx.can("publications.manage"));
    if (result.ok) revalidatePath("/app", "layout");
    return result;
  }
  if (error) return fail(error);
  revalidatePath("/app","layout");
  return {ok:true,data};
}

export async function undoMonthCopy(clientId:string, batch:string): Promise<ActionResult<number>> {
  const ctx = await getContext();
  const sb = await createClient();
  const {data,error} = await sb.rpc("undo_month_copy",{p_ws:ctx.workspace.id,p_client:clientId,p_batch:batch});
  if (error) return fail(error);
  revalidatePath("/app","layout");
  return {ok:true,data};
}

/** Client photo/logo: the file was uploaded by the browser under <workspace>/<client>/brand/. */
export async function setClientLogo(clientId: string, path: string | null): Promise<ActionResult> {
  const ctx = await getContext();
  if (!isUuid(clientId)) return fail("Cliente inválido.");
  if (path !== null && !new RegExp(`^${ctx.workspace.id}/${clientId}/brand/[0-9a-f-]{36}\\.(png|jpe?g|webp)$`).test(path)) return fail("Arquivo inválido.");
  const sb = await createClient();
  const { error } = await sb.from("clients").update({ logo_path: path }).eq("id", clientId).eq("workspace_id", ctx.workspace.id);
  if (error) return fail(error);
  revalidatePath("/app", "layout");
  return { ok: true, message: path ? "Foto atualizada." : "Foto removida." };
}

/**
 * "Baixar em alta qualidade": original files (not previews) of the month's posts,
 * as short-lived signed URLs, plus captions and Drive links as text. The browser builds the ZIP.
 */
export async function monthDownloads(clientId: string, ym: string): Promise<ActionResult<{
  files: Array<{ path: string; url: string }>; texts: Array<{ path: string; content: string }>;
}>> {
  const ctx = await getContext();
  if (!isUuid(clientId) || !/^\d{4}-\d{2}$/.test(ym)) return fail("Seleção inválida.");
  const sb = await createClient();
  const next = (() => { const d = new Date(`${ym}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); })();
  const m0 = `${ym}-01T00:00:00Z`; const m1 = `${next}-01T00:00:00Z`;
  const { data: posts, error } = await sb.from("content_items").select("id, title, planned_publish_at")
    .eq("workspace_id", ctx.workspace.id).eq("client_id", clientId).is("archived_at", null).neq("publication_status", "cancelled")
    .or(`and(planned_publish_at.gte.${m0},planned_publish_at.lt.${m1}),and(planned_publish_at.is.null,created_at.gte.${m0},created_at.lt.${m1})`)
    .order("planned_publish_at", { ascending: true, nullsFirst: false }).limit(200);
  if (error) return fail(error);
  const list = (posts ?? []) as Array<{ id: string; title: string; planned_publish_at: string | null }>;
  if (!list.length) return fail("Não há posts neste mês.");

  const { data: dels } = await sb.from("deliverables")
    .select("content_id, kind, title, current_version_id, deliverable_versions!deliverables_current_version_fk(text_content, external_url, deliverable_version_assets(position, file_assets(name, storage_path, mime_type)))")
    .in("content_id", list.map((p) => p.id)).not("current_version_id", "is", null).neq("kind", "raw_footage");
  type D = { content_id: string; kind: string; title: string; deliverable_versions: { text_content: string | null; external_url: string | null; deliverable_version_assets: Array<{ position: number; file_assets: { name: string; storage_path: string | null; mime_type: string | null } | null }> } | null };
  const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "sem título";
  const folders = new Map(list.map((p, i) => [p.id, `${String(i + 1).padStart(2, "0")} - ${safe(p.title)}`]));

  const wanted: Array<{ path: string; storage: string }> = [];
  const texts: Array<{ path: string; content: string }> = [];
  const links: string[] = [];
  for (const d of (dels ?? []) as unknown as D[]) {
    const folder = folders.get(d.content_id)!;
    const v = d.deliverable_versions;
    if (!v) continue;
    if (v.text_content) texts.push({ path: `${folder}/${safe(d.title).toLowerCase()}.txt`, content: v.text_content });
    if (v.external_url) links.push(`${folder} · ${d.title}: ${v.external_url}`);
    [...v.deliverable_version_assets].sort((a, b) => a.position - b.position).forEach((a, i, all) => {
      if (!a.file_assets?.storage_path) return;
      const ext = a.file_assets.name.includes(".") ? a.file_assets.name.split(".").pop()!.toLowerCase().slice(0, 5) : "bin";
      wanted.push({ path: `${folder}/${safe(d.title).toLowerCase()}${all.length > 1 ? `-${i + 1}` : ""}.${ext}`, storage: a.file_assets.storage_path });
    });
  }
  if (links.length) texts.push({ path: "links-do-drive.txt", content: `Arquivos hospedados no Google Drive (não entram no ZIP):\n\n${links.join("\n")}\n` });
  if (!wanted.length && !texts.length) return fail("Os posts deste mês ainda não têm arquivos.");
  const { data: signed } = wanted.length ? await sb.storage.from("workspace-files").createSignedUrls(wanted.map((w) => w.storage), 900) : { data: [] };
  const byPath = new Map((signed ?? []).filter((s) => s.signedUrl).map((s) => [s.path as string, s.signedUrl as string]));
  return { ok: true, data: { files: wanted.filter((w) => byPath.has(w.storage)).map((w) => ({ path: w.path, url: byPath.get(w.storage)! })), texts } };
}
