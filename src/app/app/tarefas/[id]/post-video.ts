import "server-only";
import { signPaths, type AssetRow, type VersionRow } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { parseMediaLink } from "@/lib/media-link";

export async function taskPostVideo(contentId: string | null, workspaceId: string) {
  if (!contentId) return null;
  const sb = await createClient();
  const { data, error } = await sb.from("deliverables")
    .select(`kind, version:deliverable_versions!deliverables_current_version_fk(external_url,
      deliverable_version_assets(position, file_assets(mime_type, storage_path, preview_path, drive_file_id, external_url)))`)
    .eq("workspace_id", workspaceId).eq("content_id", contentId)
    .in("kind", ["video", "raw_footage"]).not("current_version_id", "is", null).order("position");
  if (error) throw error;
  type File = Pick<AssetRow, "mime_type" | "storage_path" | "preview_path" | "drive_file_id" | "external_url">;
  type Version = Pick<VersionRow, "external_url"> & { deliverable_version_assets: { position: number; file_assets: File | null }[] };
  const rows = (data ?? []) as unknown as { kind: string; version: Version | null }[];
  for (const { version } of rows.sort((a, b) => Number(b.kind === "video") - Number(a.kind === "video"))) {
    if (!version) continue;
    const external = (url: string | null) => {
      const link = parseMediaLink(url);
      if (!link || link.kind === "drive-folder") return null;
      const direct = link.kind === "other" && /\.(mp4|webm|mov|m4v|ogv)$/i.test(new URL(link.open).pathname);
      return { url: link.open, direct };
    };
    for (const { file_assets: file } of version.deliverable_version_assets.sort((a, b) => a.position - b.position)) {
      if (!file || (file.mime_type && !file.mime_type.startsWith("video/"))) continue;
      const path = file.preview_path ?? file.storage_path;
      if (path) {
        const url = (await signPaths([path])).get(path);
        if (url) return { url, direct: true };
      }
      const source = external(file.drive_file_id ? `https://drive.google.com/file/d/${file.drive_file_id}/view` : file.external_url);
      if (source) return source;
    }
    const source = external(version.external_url);
    if (source) return source;
  }
  return null;
}
