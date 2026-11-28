import { googleApiKey } from "@/lib/env";
import { driveStreamUrl, parseMediaLink } from "@/lib/media-link";
import { getPortalSession, portalRpc, TOKEN_RE, videoAsset, videoLink, type PortalData } from "@/lib/portal";
import { createAdminClient } from "@/lib/supabase/admin";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
const failure = (status: number) => new Response(null, { status, headers: privateHeaders });

export async function GET(request: Request, { params }: { params: Promise<{token: string; version: string}> }) {
  const { token, version } = await params;
  const session = TOKEN_RE.test(token) && await getPortalSession(token);
  if (!session) return failure(403);
  const { data, error } = await portalRpc().rpc("portal_get", { p_token: token, p_session: session });
  if (error || !data) return failure(403);
  const d = (data as PortalData).items.flatMap(item => item.deliverables).find(d => d.version?.id === version);
  if (!d?.version) return failure(404);
  const id = new URL(request.url).searchParams.get("asset");
  const asset = d.version.assets.find(a => a.id === id);
  if (id !== null && (!asset || !videoAsset(asset, d.kind))) return failure(404);
  if (id === null && !videoLink(d.kind, d.version.external_url)) return failure(404);

  // Only RPC-authorized paths in the private bucket or an official Drive API file ID.
  const path = asset?.preview_path || (asset?.provider === "supabase" ? asset.path : null);
  let source: string | null = null;
  if (path) {
    const signed = await createAdminClient().storage.from("workspace-files").createSignedUrl(path, 300);
    source = signed.data?.signedUrl ?? null;
  } else {
    const drive = parseMediaLink(d.version.external_url);
    const file = asset ? asset.drive_file_id : drive?.kind === "drive" ? drive.id : null;
    if (file && /^[A-Za-z0-9_-]{10,200}$/.test(file)) {
      source = driveStreamUrl(file, googleApiKey()) ??
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(file)}&export=download`;
    }
  }
  if (!source) return failure(404);
  const range = request.headers.get("range");
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return failure(416);
  let upstream: Response;
  try {
    upstream = await fetch(source, { headers: range ? { Range: range } : {}, cache: "no-store", redirect: "error", signal: request.signal });
  } catch {
    return failure(502);
  }
  const headers = new Headers(privateHeaders);
  for (const name of ["content-length", "content-range", "accept-ranges"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (upstream.status === 416) {
    await upstream.body?.cancel();
    headers.delete("content-length");
    return new Response(null, { status: 416, headers });
  }
  const type = upstream.headers.get("content-type")?.split(";")[0];
  if (!upstream.ok || !(type?.startsWith("video/") || type === "application/octet-stream")) {
    await upstream.body?.cancel();
    return failure(502);
  }
  const originalType = !asset?.preview_path && asset?.mime_type?.startsWith("video/") ? asset.mime_type : "video/mp4";
  headers.set("content-type", type === "application/octet-stream" ? originalType : type);
  return new Response(upstream.body, { status: upstream.status, headers });
}
