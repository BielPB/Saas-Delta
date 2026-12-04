import { googleApiKey } from "@/lib/env";
import { driveStreamUrl, parseMediaLink } from "@/lib/media-link";
import { getPortalSession, portalRpc, TOKEN_RE, videoAsset, videoLink, type PortalData } from "@/lib/portal";
import { createAdminClient } from "@/lib/supabase/admin";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" };
const failure = (status: number) => new Response(null, { status, headers: privateHeaders });

// Google can redirect a media request to a download host. Keep every hop
// on an HTTPS Google media origin and return only the bytes to the browser.
async function fetchMedia(source: string, request: Request, range: string | null, drive: boolean) {
  let url = new URL(source);
  for (let hop = 0; hop < 5; hop++) {
    const response = await fetch(url.href, {
      headers: range ? { Range: range } : {}, cache: "no-store",
      redirect: drive ? "manual" : "error", signal: request.signal,
    });
    if (!drive || ![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) break;
    url = new URL(location, url);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        !(["www.googleapis.com", "drive.google.com", "drive.usercontent.google.com"].includes(url.hostname) ||
          url.hostname.endsWith(".googleusercontent.com"))) break;
  }
  return null;
}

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
  const range = request.headers.get("range");
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return failure(416);
  const link = parseMediaLink(d.version.external_url);
  const file = asset ? asset.drive_file_id : link?.kind === "drive" ? link.id : null;
  const paths = new Set([asset?.preview_path, asset?.provider === "supabase" ? asset.path : null]);
  async function* sources() {
    for (const path of paths) {
      if (!path) continue;
      const signed = await createAdminClient().storage.from("workspace-files").createSignedUrl(path, 300);
      if (signed.data?.signedUrl) yield { url: signed.data.signedUrl, drive: false, preview: path === asset?.preview_path };
    }
    if (!file || !/^[A-Za-z0-9_-]{10,200}$/.test(file)) return;
    const api = driveStreamUrl(file, googleApiKey());
    if (api) yield { url: api, drive: true, preview: false };
    const download = new URL("https://drive.usercontent.google.com/download");
    download.search = new URLSearchParams({ id: file, export: "download", confirm: "t" }).toString();
    if (link?.kind === "drive" && link.id === file && d?.version?.external_url) {
      const key = new URL(d.version.external_url).searchParams.get("resourcekey");
      if (key) download.searchParams.set("resourcekey", key);
    }
    yield { url: download.href, drive: true, preview: false };
  }

  let upstream: Response | null = null;
  let preview = false;
  let attempted = false;
  for await (const source of sources()) {
    attempted = true;
    try {
      const response = await fetchMedia(source.url, request, range, source.drive);
      const mime = response?.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (response && (response.status === 416 || (response.ok &&
          (mime?.startsWith("video/") || mime === "application/octet-stream")))) {
        upstream = response;
        preview = source.preview;
        break;
      }
      await response?.body?.cancel();
    } catch {
      if (request.signal.aborted) break;
    }
  }
  if (!upstream) return failure(attempted ? 502 : 404);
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
  const type = upstream.headers.get("content-type")!.split(";")[0].trim().toLowerCase();
  const originalType = !preview && asset?.mime_type?.startsWith("video/") ? asset.mime_type : "video/mp4";
  headers.set("content-type", type === "application/octet-stream" ? originalType : type);
  return new Response(upstream.body, { status: upstream.status, headers });
}
