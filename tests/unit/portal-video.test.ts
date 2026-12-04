import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/aprovacao/[token]/video/[version]/route";
import { protectPortalVideos, type PortalData } from "@/lib/portal";

const { session, rpc, sign } = vi.hoisted(() => ({ session: vi.fn(), rpc: vi.fn(), sign: vi.fn() }));
vi.mock("@/lib/portal", async original => ({
  ...await original<typeof import("@/lib/portal")>(), getPortalSession: session, portalRpc: () => ({ rpc }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ createSignedUrl: sign }) } }) }));

const token = "a".repeat(64);
const url = `https://crm.test/aprovacao/${token}/video/v1?asset=a1`;
function batch() {
  return { items: [{ deliverables: [{ kind: "video", version: {
    id: "v1", external_url: "https://drive.google.com/file/d/abcdefghijkl/view",
    assets: [{ id: "a1", name: "clip.mov", mime_type: "video/quicktime", provider: "drive",
      preview_path: "private/preview.mp4", path: "private/original.mov", drive_file_id: "abcdefghijkl" }],
  } }] }] } as unknown as PortalData;
}
function get(request = new Request(url)) {
  return GET(request, { params: Promise.resolve({ token, version: "v1" }) });
}
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("serializes internal playback references without video sources", () => {
  const data = batch();
  protectPortalVideos(data, token);
  const payload = JSON.stringify(data);
  expect(payload).toContain(`/aprovacao/${token}/video/v1?asset=a1`);
  expect(payload).not.toMatch(/private\/|drive\.google|abcdefghijkl/);
});
it("requires a valid session and the specific asset in the authorized batch", async () => {
  expect((await get()).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  session.mockResolvedValue("session");
  rpc.mockResolvedValueOnce({ error: {} }).mockResolvedValueOnce({ data: batch() });
  expect((await get()).status).toBe(403);
  expect((await get(new Request(url.replace("asset=a1", "asset=another")))).status).toBe(404);
  expect(sign).not.toHaveBeenCalled();
});
it("streams the authorized preview range without exposing the origin", async () => {
  session.mockResolvedValue("session");
  rpc.mockResolvedValue({ data: batch() });
  sign.mockResolvedValue({ data: { signedUrl: "https://storage.test/signed" } });
  const fetcher = vi.fn().mockResolvedValue(new Response("xyz", { status: 206, headers: {
    "content-type": "video/mp4", "content-length": "3", "content-range": "bytes 0-2/9000",
    "content-disposition": "attachment", "location": "https://storage.test/signed",
  } }));
  vi.stubGlobal("fetch", fetcher);
  const response = await get(new Request(url, { headers: { range: "bytes=0-2" } }));
  expect(sign).toHaveBeenCalledWith("private/preview.mp4", 300);
  expect(fetcher.mock.calls[0][1].headers).toEqual({ Range: "bytes=0-2" });
  expect(response.status).toBe(206);
  expect(response.headers.get("content-range")).toBe("bytes 0-2/9000");
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(await response.text()).toBe("xyz");
});

it("keeps legacy Drive links behind the session and rejects a provider login page", async () => {
  session.mockResolvedValue("session");
  const data = batch();
  data.items[0].deliverables[0].version!.assets = [];
  rpc.mockResolvedValue({ data });
  const fetcher = vi.fn().mockResolvedValue(new Response("<html>Login</html>", { headers: { "content-type": "text/html" } }));
  vi.stubGlobal("fetch", fetcher);
  const response = await get(new Request(url.split("?")[0]));
  expect(response.status).toBe(502);
  expect(await response.text()).toBe("");
  expect(["www.googleapis.com", "drive.usercontent.google.com"]).toContain(new URL(fetcher.mock.calls[0][0]).hostname);
});

it("plays a shared Drive file after an unavailable preview and a Google media redirect", async () => {
  session.mockResolvedValue("session");
  rpc.mockResolvedValue({ data: batch() });
  sign.mockResolvedValue({ data: null });
  vi.stubEnv("GOOGLE_API_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_API_KEY", "");
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302,
    headers: { location: "https://media.googleusercontent.com/clip" } }))
    .mockResolvedValueOnce(new Response("abc", { status: 206, headers: {
      "content-type": "video/mp4", "content-range": "bytes 0-2/30",
    } }));
  vi.stubGlobal("fetch", fetcher);
  const response = await get(new Request(url, { headers: { range: "bytes=0-2" } }));
  expect(response.status).toBe(206);
  expect(fetcher.mock.calls[1][1].headers.Range).toBe("bytes=0-2");
  expect(await response.text()).toBe("abc");
});
