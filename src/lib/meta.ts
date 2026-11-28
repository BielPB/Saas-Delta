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
