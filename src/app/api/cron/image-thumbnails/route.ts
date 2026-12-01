import { timingSafeEqual } from "node:crypto";
import sharp from "sharp";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = serverEnv().cronSecret;
  const authorization = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
    return new Response(null, { status: 401 });
  }

  const admin = createAdminClient();
  const bucket = admin.storage.from("workspace-files");
  const { data: assets, error } = await admin.from("file_assets")
    .select("id, workspace_id, client_id, storage_path")
    .eq("provider", "supabase").eq("storage_bucket", "workspace-files")
    .eq("status", "available").is("archived_at", null).is("thumbnail_path", null)
    .in("mime_type", ["image/jpeg", "image/png", "image/webp"])
    .or("size_bytes.is.null,size_bytes.gt.102400")
    .order("updated_at").order("id").limit(12);
  if (error) return Response.json({ error: "Falha ao listar imagens." }, { status: 500 });

  let generated = 0, failed = 0;
  const started = Date.now();
  for (const asset of assets ?? []) {
    if (Date.now() - started > 40_000) break;
    const source: string = asset.storage_path ?? "";
    const prefix = `${asset.workspace_id}/${asset.client_id ?? "_shared"}/`;
    try {
      if (!source.startsWith(prefix) || !/^[\w.-]+\/[\w.-]+$/.test(source.slice(prefix.length)) ||
        source.split("/").some(part => part === "." || part === "..")) throw new Error("path");
      const { data, error: downloadError } = await bucket.download(source);
      if (downloadError || !data) throw new Error("download");
      let path = source;
      const input = Buffer.from(await data.arrayBuffer());
      let thumbnail: Buffer | undefined;
      try {
        thumbnail = await sharp(input).rotate().resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 72 }).toBuffer();
      } catch {
        // Undecodable or oversized image. Keep its original and avoid downloading it every day.
      }
      if (thumbnail && thumbnail.length < input.length) {
        path = `${prefix}_thumbnails/${asset.id}.webp`;
        const { error: uploadError } = await bucket.upload(path, thumbnail, { contentType: "image/webp", upsert: true });
        if (uploadError) throw new Error("upload");
      }
      const { error: updateError } = await admin.from("file_assets").update({ thumbnail_path: path })
        .eq("id", asset.id).eq("storage_path", source).is("thumbnail_path", null);
      if (updateError) throw new Error("update");
      if (path !== source) generated++;
    } catch {
      failed++;
      // Revisit transient failures after the rest of the backlog.
      await admin.from("file_assets").update({ updated_at: new Date().toISOString() })
        .eq("id", asset.id).is("thumbnail_path", null);
    }
  }
  return Response.json({ generated, failed }, { status: failed ? 500 : 200 });
}
