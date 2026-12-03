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
    rpc: async () => ({ data: { workspace: "agency", client_id: "client", client: "Agência São João", name: "Lote", path: withCover ? coverPath : null } }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { logo_path: logoPath, brand_color: "#205aa0" } }) }) }) }),
    storage: { from: () => ({ download }) },
  });
  const response = await GET(new Request("https://example.org"), { params: Promise.resolve({ token: "a".repeat(64) }) });
  const image = Buffer.from(await response.arrayBuffer());
  const background = await sharp(image).extract({ left: 1000, top: 600, width: 1, height: 1 }).raw().toBuffer();
  [32, 90, 160].forEach((expected, i) => expect(Math.abs(background[i] - expected)).toBeLessThan(4));
  const sample = await sharp(image).extract({
    left: withCover ? 1038 : 600, top: withCover ? 462 : 205, width: 1, height: 1,
  }).raw().toBuffer();
  expect(download).toHaveBeenCalledWith(logoPath);
  expect(sample[1]).toBeGreaterThan(240);
  expect(sample[0]).toBeLessThan(15);
});

it("keeps dark ink visible around a transparent cutout on a dark brand color", async () => {
  const logo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path fill="black" fill-rule="evenodd" d="M0 0h100v100H0z M30 30v40h40V30z"/></svg>')).png().toBuffer();
  admin.mockReturnValue({
    rpc: async () => ({ data: { workspace: "agency", client_id: "client", client: "São João", name: "Feed" } }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { logo_path: "agency/_shared/logo.png", brand_color: "#460917" } }) }) }) }),
    storage: { from: () => ({ download: async () => ({ data: new Blob([new Uint8Array(logo)]) }) }) },
  });
  const response = await GET(new Request("https://example.org"), { params: Promise.resolve({token: "a".repeat(64)}) });
  const image = Buffer.from(await response.arrayBuffer());
  const pixel = (left: number) => sharp(image).extract({left, top:205, width:1, height:1}).raw().toBuffer();
  expect(Math.max(...await pixel(510))).toBeLessThan(10);
  expect(Math.min(...await pixel(600))).toBeGreaterThan(245);
});
