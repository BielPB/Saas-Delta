import type { Metadata } from "next";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { contentFilters, contentSelect, listClientsLite, listFormats, listMembers, listServicesLite, parseFilters, postThumbs, thumbnails, type ContentRow } from "@/lib/data";
import { formatGroups } from "@/lib/post-status";
import { PageHeader } from "@/components/ui/primitives";
import { FilterBar } from "@/components/content/filter-bar";
import { CalendarMonth } from "@/components/calendar/calendar-month";

export const metadata: Metadata = { title: "Calendário editorial" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const ctx = await getContext();
  const raw = await searchParams;
  const f = parseFilters(contentFilters, raw);
  const ws = ctx.workspace.id;
  const sb = await createClient();
  const now = new Date();
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(raw.dia ?? "") ? new Date(raw.dia+"T12:00:00Z") : null;
  const validDay = requested && Number.isFinite(requested.getTime()) && requested.toISOString().slice(0,10) === raw.dia ? raw.dia : undefined;
  const center = validDay ? requested! : now;
  const from = new Date(center.getFullYear(), center.getMonth() - 3, 1).toISOString();
  const to = new Date(center.getFullYear(), center.getMonth() + 6, 1).toISOString();

  let q = sb.from("content_items").select(contentSelect).eq("workspace_id", ws).is("archived_at", null)
    .or(`planned_publish_at.is.null,and(planned_publish_at.gte.${from},planned_publish_at.lt.${to})`).limit(1000);
  if (f.cliente) q = q.eq("client_id", f.cliente);
  if (f.servico) q = q.eq("service_id", f.servico);
  if (f.formato) q = q.eq("format_id", f.formato);
  if (f.aprovacao) q = q.eq("approval_status", f.aprovacao);
  if (f.publicacao && f.publicacao !== "late") q = q.eq("publication_status", f.publicacao);
  const canal = typeof raw.canal === "string" && /^[a-z_]+$/.test(raw.canal) ? raw.canal : null;
  if (canal) q = q.eq("channel", canal);

  const [{ data }, clients, services, formats, members] = await Promise.all([q, listClientsLite(ws), listServicesLite(ws), listFormats(ws), listMembers(ws)]);
  const rows = (data ?? []) as unknown as ContentRow[];
  const [thumb, art] = await Promise.all([thumbnails(rows), postThumbs(rows.map((r) => r.id))]);
  const fmtKey = new Map(formats.map((x) => [x.id, x.key]));
  const hrefOf = (r: ContentRow) => {
    const g = formatGroups.find((x) => x.formats.includes(fmtKey.get(r.format_id) ?? ""))?.key ?? "posts";
    const at = r.planned_publish_at ?? r.created_at;
    return `/app/clientes/${r.client_id}?aba=${g}&mes=${at.slice(0, 7)}&post=${r.id}`;
  };

  const destinations = rows.length ? await sb.from("content_items").select("id,social_client_pages!social_page_id(page_name,instagram_username)")
    .eq("workspace_id",ws).not("social_page_id","is",null).in("id",rows.map(r=>r.id)) : {data:[]};
  const accountByContent = new Map((destinations.data ?? []).map(d => [d.id,d.social_client_pages as unknown as {page_name:string;instagram_username:string|null}]));
  // Captions (current version) for one-click copy.
  const ids = rows.map((r) => r.id);
  const { data: caps } = ids.length
    ? await sb.from("deliverables").select("content_id, deliverable_versions!deliverables_current_version_fk(text_content)").in("content_id", ids).eq("kind", "caption")
    : { data: [] };
  const caption = new Map((caps ?? []).map((c) => [c.content_id as string, ((c.deliverable_versions as unknown as { text_content: string | null } | null)?.text_content) ?? null]));

  return (
    <>
      <PageHeader title="Calendário" />
      <FilterBar clients={clients} services={services} formats={formats}
        members={members.filter((m) => m.status === "active" && m.user_id).map((m) => ({ id: m.user_id, name: m.full_name }))}
        show={["cliente", "servico", "formato", "aprovacao", "publicacao"]} />
      <CalendarMonth key={validDay} initialDate={validDay} initialMode={validDay ? "dia" : "mes"} canEdit={ctx.can("publications.manage") || ctx.can("contents.manage")}
        items={rows.filter((r) => !f.publicacao || f.publicacao !== "late" || (r.planned_publish_at && new Date(r.planned_publish_at) < now && !["published", "cancelled"].includes(r.publication_status)))
          .map((r) => ({
            id: r.id, code: r.code, title: r.title, client: r.clients?.name ?? "", at: r.scheduled_at ?? r.planned_publish_at,
            publication_status: r.publication_status, approval_status: r.approval_status, planned_publish_at: r.planned_publish_at,
            scheduled_at: r.scheduled_at, color: r.client_services?.color ?? null, thumb: thumb(r) ?? art.get(r.id)?.url ?? null, channel: r.channel, href: hrefOf(r),
            destination: r.channel === "instagram" && accountByContent.get(r.id)?.instagram_username ? "@"+accountByContent.get(r.id)!.instagram_username : accountByContent.get(r.id)?.page_name,
            format: r.content_formats?.name ?? "", caption: caption.get(r.id) ?? null,
          }))} />
    </>
  );
}
