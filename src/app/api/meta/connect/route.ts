import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/lib/auth";
import { integrations } from "@/lib/env";
import { metaLoginUrl } from "@/lib/meta";
import { requestOrigin } from "@/lib/origin";

export async function GET(request: NextRequest) {
  const ctx = await getContext();
  const back = (error: string) => NextResponse.redirect(new URL(`/app/integracoes?erro=${error}`, request.url));
  if (!ctx.can("integrations.manage")) return back("permissao");
  if (!integrations.meta()) return back("meta_config");
  const state = randomBytes(32).toString("base64url");
  const res = NextResponse.redirect(metaLoginUrl(state, `${await requestOrigin()}/api/meta/callback`));
  res.cookies.set("df_meta_oauth", [state, ctx.workspace.id, ctx.user.id].join("."), {
    path: "/api/meta", httpOnly: true, secure: true, sameSite: "lax", maxAge: 600,
  });
  return res;
}
