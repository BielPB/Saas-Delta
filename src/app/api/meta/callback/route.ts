import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/auth";
import { connectMetaAccount } from "@/lib/meta";
import { requestOrigin } from "@/lib/origin";
import { encrypt } from "@/lib/drive/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const back = (query: string) => {
    const res = NextResponse.redirect(new URL(`/app/integracoes?${query}`, request.url));
    res.cookies.delete({ name: "df_meta_oauth", path: "/api/meta" });
    return res;
  };
  if (!ctx.can("integrations.manage")) return back("erro=permissao");
  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  if (!state || request.cookies.get("df_meta_oauth")?.value !== [state, ctx.workspace.id, ctx.user.id].join(".")) return back("erro=estado");
  const code = params.get("code");
  if (params.has("error") || !code) return back("erro=meta_cancelado");
  try {
    const { account, pages, token } = await connectMetaAccount(code, `${await requestOrigin()}/api/meta/callback`);
    if (!pages.length) return back("erro=meta_vazio");
    const { error } = await createAdminClient().from("meta_connections").upsert({
      workspace_id: ctx.workspace.id, account_id: account.id, account_name: account.name, pages,
      token_encrypted: encrypt(token.access_token),
      expires_at: token.expires_in ? new Date(Date.now() + token.expires_in * 1000).toISOString() : null,
    }, { onConflict: "workspace_id,account_id" });
    return back(error ? "erro=salvar" : "ok=meta");
  } catch {
    return back("erro=meta_api");
  }
}
