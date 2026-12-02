import path from "node:path";
import sharp from "sharp";
import { approvalCardColors } from "@/lib/brand";
import { TOKEN_RE } from "@/lib/portal";
import { isConfigured, serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

interface Artwork {
  client: string; name: string; month: string | null; video: boolean;
  workspace: string; client_id: string; path: string | null;
}
const escapeXml = (s: string) => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

export async function GET(_: Request, { params }: { params: Promise<{token: string}> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return new Response(null, {status:404});
  let art: Artwork | null = null;
  let brandColor: string | undefined;
  let cover: Buffer | undefined;
  let companyLogo: Buffer | undefined;
  if (isConfigured() && serverEnv().serviceRoleKey) {
    const admin = createAdminClient();
    const { data } = await admin.rpc("approval_card_art", {p_token: token});
    art = data as Artwork | null;
    if (art?.path?.startsWith(`${art.workspace}/${art.client_id}/`) && /^[\w./-]+$/.test(art.path) && !art.path.split("/").includes("..")) {
      const { data: blob } = await admin.storage.from("workspace-files").download(art.path);
      if (blob && blob.size <= 8 * 1024 * 1024) {
        try {
          cover = await sharp(Buffer.from(await blob.arrayBuffer()), {limitInputPixels:16000000})
            .rotate().resize(1200,410,{fit:"cover"}).jpeg().toBuffer();
        } catch { /* Use the brand artwork for an unreadable cover. */ }
      }
    }
    if (art) {
      const { data: workspace } = await admin.from("workspaces").select("logo_path, brand_color").eq("id", art.workspace).maybeSingle();
      brandColor = workspace?.brand_color;
      const logoPath = workspace?.logo_path;
      if (typeof logoPath === "string" && logoPath.startsWith(`${art.workspace}/_shared/`) &&
          /^[\w./-]+$/.test(logoPath) && !logoPath.split("/").includes("..")) {
        const { data: blob } = await admin.storage.from("workspace-files").download(logoPath);
        if (blob) {
          try {
            companyLogo = await sharp(Buffer.from(await blob.arrayBuffer()), { limitInputPixels: 50000000 })
              .rotate().resize(cover ? 220 : 540, cover ? 72 : 220, {
                fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 },
              }).png().toBuffer();
          } catch { /* Fall back to the system mark when a logo cannot be decoded. */ }
        }
      }
    }
  }
  const month = art?.month?.slice(0,7).split("-").reverse().join("/") ?? art?.name.match(/\d{2}\/\d{4}$/)?.[0];
  const subtitle = art ? [art.client.slice(0,43),month].filter(Boolean).join(" · ") : "Ninne CRM";
  const heading = art?.video ? "Vídeos revisados" : "Conteúdos para aprovação";
  const { background, foreground } = approvalCardColors(brandColor);
  const svg = Buffer.from(`<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="grid" width="70" height="70" patternUnits="userSpaceOnUse"><path d="M70 0H0V70" fill="none" stroke="${foreground}" stroke-opacity=".12"/></pattern></defs><rect width="1200" height="630" fill="${background}"/><rect width="1200" height="410" fill="url(#grid)"/><rect y="410" width="1200" height="220" fill="${background}"/><circle cx="62" cy="466" r="7" fill="${foreground}"/><text x="85" y="478" font-family="sans-serif" font-size="30" fill="${foreground}">${escapeXml(subtitle)}</text><text x="52" y="568" font-family="sans-serif" font-weight="bold" font-size="65" fill="${foreground}">${heading}</text></svg>`);
  const logo = companyLogo ?? await sharp(path.join(process.cwd(),"public/brand/ninne-navbar.webp")).resize({height:cover ? 55 : 215}).png().toBuffer();
  const layers = cover ? [{input:cover,top:0,left:0},{input:logo,top:companyLogo ? 426 : 451,left:companyLogo ? 928 : 1090}] : [{input:logo,top:95,left:companyLogo ? 330 : 466}];
  const jpeg = await sharp(svg).composite(layers).jpeg({quality:82}).toBuffer();
  return new Response(new Uint8Array(jpeg), {headers:{"Content-Type":"image/jpeg","Cache-Control":"private, no-store","X-Robots-Tag":"noindex"}});
}
