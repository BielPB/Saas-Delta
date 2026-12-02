import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { GET } from "@/app/aprovacao/[token]/capa/route";

const { admin } = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: admin }));
vi.mock("@/lib/env", () => ({ isConfigured: () => true, serverEnv: () => ({ serviceRoleKey: "test" }) }));
vi.mock("@/lib/portal", () => ({ TOKEN_RE: /^[0-9a-f]{64}$/ }));

it.each([true, false])("renders the workspace logo in the shared JPEG (with cover: %s)", async withCover => {
  const logoPath = "agency/_shared/logo/company.png";
  const coverPath = "agency/client/art.jpg";
  const makeImage = async (background: string) => new Blob([new Uint8Array(await sharp({
    create: { width: 200, height: 80, channels: 3, background },
  }).png().toBuffer())]);
  const download = vi.fn(async (path: string) => ({ data: await makeImage(path === logoPath ? "#00ff00" : "#111111") }));
  admin.mockReturnValue({
    rpc: async () => ({ data: { workspace: "agency", client_id: "client", client: "Cliente", name: "Lote", path: withCover ? coverPath : null } }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { logo_path: logoPath } }) }) }) }),
    storage: { from: () => ({ download }) },
  });
  const response = await GET(new Request("https://example.org"), { params: Promise.resolve({ token: "a".repeat(64) }) });
  const sample = await sharp(Buffer.from(await response.arrayBuffer())).extract({
    left: withCover ? 1038 : 600, top: withCover ? 462 : 205, width: 1, height: 1,
  }).raw().toBuffer();
  expect(download).toHaveBeenCalledWith(logoPath);
  expect(sample[1]).toBeGreaterThan(240);
  expect(sample[0]).toBeLessThan(15);
});
