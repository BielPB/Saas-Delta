import "server-only";
import { z } from "zod";
import { serverEnv } from "@/lib/env";

const version = "v25.0";
const graph = `https://graph.facebook.com/${version}`;
export function metaLoginUrl(state: string, redirectUri: string) {
  const { metaAppId, metaConfigId } = serverEnv();
  const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
  url.search = new URLSearchParams({ client_id: metaAppId, config_id: metaConfigId, response_type: "code", redirect_uri: redirectUri, state }).toString();
  return url;
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive().optional() });
async function tokenRequest(params: Record<string, string>) {
  const { metaAppId, metaAppSecret } = serverEnv();
  const response = await fetch(`${graph}/oauth/access_token`, {
    method: "POST", cache: "no-store",
    body: new URLSearchParams({ client_id: metaAppId, client_secret: metaAppSecret, ...params }),
  });
  if (!response.ok) throw new Error("meta_token");
  return tokenSchema.parse(await response.json());
}

export async function connectMetaAccount(code: string, redirectUri: string) {
  const initial = await tokenRequest({ code, redirect_uri: redirectUri });
  const token = await tokenRequest({ grant_type: "fb_exchange_token", fb_exchange_token: initial.access_token });
  const options = { headers: { Authorization: `Bearer ${token.access_token}` }, cache: "no-store" as const };
  const me = await fetch(`${graph}/me?fields=id,name`, options);
  if (!me.ok) throw new Error("meta_account");
  const account = z.object({ id: z.string(), name: z.string() }).parse(await me.json());
  const page = z.object({
    id: z.string(), name: z.string(),
    instagram_business_account: z.object({ id: z.string(), username: z.string().optional() }).nullish(),
  });
  const pages: z.infer<typeof page>[] = [];
  const params = new URLSearchParams({ fields: "id,name,instagram_business_account{id,username}", limit: "100" });
  const seen = new Set<string>();
  while (true) {
    const response = await fetch(`${graph}/me/accounts?${params}`, options);
    if (!response.ok) throw new Error("meta_pages");
    const batch = z.object({ data: z.array(page), paging: z.object({
      next: z.string().optional(), cursors: z.object({ after: z.string().optional() }).optional(),
    }).optional() }).parse(await response.json());
    pages.push(...batch.data);
    if (!batch.paging?.next) break;
    const after = batch.paging.cursors?.after;
    if (!after || seen.has(after)) throw new Error("meta_pagination");
    seen.add(after);
    params.set("after", after);
  }
  return { account, pages, token };
}

const mediaUrl = z.string().optional().transform(value => {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.searchParams.has("access_token")) return url.href;
  } catch { /* A post may have no playable media. */ }
  return undefined;
});

export interface SocialPost {
  id: string;
  network: "Facebook" | "Instagram";
  date: string;
  text: string;
  image?: string;
  video?: string;
  likes?: number;
  comments?: number;
}

async function readGraph(path: string, fields: string, token: string, after?: string) {
  const url = new URL(`${graph}/${path}`);
  url.searchParams.set("fields", fields);
  if (path.includes("/")) url.searchParams.set("limit", "25");
  if (after) url.searchParams.set("after", after);
  const response = await fetch(url, {
    cache: "no-store", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("meta_read");
  return response.json();
}

type Cursors = { facebook?: string; instagram?: string };
function nextCursor(batch: { paging?: { next?: string; cursors?: { after?: string } } }) {
  return batch.paging?.next ? batch.paging.cursors?.after : undefined;
}

export async function readPagePosts(pageId: string, userToken: string, after?: Cursors) {
  const page = z.object({
    access_token: z.string().min(1), name: z.string(),
    instagram_business_account: z.object({ id: z.string(), username: z.string().optional() }).nullish(),
  }).parse(await readGraph(pageId, "access_token,name,instagram_business_account{id,username}", userToken));
  const ig = page.instagram_business_account;
  const [fb, instagram] = await Promise.all([
    !after || after.facebook ? readGraph(`${pageId}/published_posts`, "id,message,created_time,full_picture,attachments{media}", page.access_token, after?.facebook) : { data: [] },
    ig && (!after || after.instagram) ? readGraph(`${ig.id}/media`, "id,caption,timestamp,media_type,media_url,thumbnail_url,like_count,comments_count", userToken, after?.instagram) : { data: [] },
  ]);
  const fbRows = z.object({ data: z.array(z.object({
    id: z.string(), message: z.string().optional(), created_time: z.string(), full_picture: mediaUrl,
    attachments: z.object({data: z.array(z.object({media: z.object({source:mediaUrl}).optional()}))}).optional(),
  })) }).parse(fb).data;
  const igRows = z.object({ data: z.array(z.object({
    id: z.string(), timestamp: z.string(), caption: z.string().optional(), media_type: z.string(),
    media_url: mediaUrl, thumbnail_url: mediaUrl, like_count: z.number().optional(), comments_count: z.number().optional(),
  })) }).parse(instagram).data;
  const publications: SocialPost[] = [
    ...fbRows.map(r => ({ id: r.id, network: "Facebook" as const, date: r.created_time, text: r.message ?? "", image: r.full_picture, video: r.attachments?.data[0]?.media?.source })),
    ...igRows.map(r => ({
      id: r.id, network: "Instagram" as const, date: r.timestamp, text: r.caption ?? "",
      image: r.media_type === "VIDEO" ? r.thumbnail_url : r.media_url,
      video: r.media_type === "VIDEO" ? r.media_url : undefined, likes: r.like_count, comments: r.comments_count,
    })),
  ];
  return { cursors: { facebook: nextCursor(fb), instagram: nextCursor(instagram) }, page_name: page.name, instagram_username: ig?.username ?? null, publications: publications.sort((a,b) => Date.parse(b.date) - Date.parse(a.date)) };
}

export async function readInstagramReach(mediaId: string, token: string): Promise<number | null> {
  const url = new URL(`${graph}/${encodeURIComponent(mediaId)}/insights`);
  url.searchParams.set("metric", "reach");
  const response = await fetch(url, {
    cache: "no-store", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("meta_insights");
  const result = z.object({data:z.array(z.object({name:z.string(),values:z.array(z.object({value:z.number()}))}))}).parse(await response.json());
  return result.data.find(metric => metric.name === "reach")?.values.at(-1)?.value ?? null;
}
