import { beforeEach, expect, it, vi } from "vitest";
import { createPostsFromLinks } from "@/app/app/clientes/[id]/bulk-actions";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getContext: async () => ({ workspace: { id: "workspace", timezone: "America/Fortaleza" } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from }) }));
vi.mock("@/lib/drive/google", () => ({}));

const input = {
  clientId: "e179fbc1-2434-47cc-a88c-102d5c61ca55",
  formatId: "17e18caa-7cbd-4577-87e9-95d909d130f5",
  plannedAt: "2026-12-01T09:00", posts: true,
  items: [{ url: "https://drive.google.com/file/d/abcdefghijkl/view", title: "10", serviceId: "9e30473a-cfa9-418c-8538-882663b9edb2" }],
};

beforeEach(() => vi.resetAllMocks());

it("anexa a arte do carrossel quando a função de lote ainda não está disponível", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ data: "post" }).mockResolvedValueOnce({});
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockResolvedValue({ data: [{ id: "arte", kind: "carousel" }] }) };
  from.mockReturnValue(query);
  expect(await createPostsFromLinks(input)).toMatchObject({ ok: true, data: { created: 1 } });
  expect(rpc).toHaveBeenCalledWith("create_content", expect.objectContaining({
    p_fields: { service_id: input.items[0].serviceId, planned_publish_at: "2026-12-01T12:00:00.000Z" },
  }));
  expect(rpc).toHaveBeenCalledWith("add_deliverable_version", expect.objectContaining({
    p_deliverable: "arte", p_external_url: input.items[0].url,
  }));
});

it("não repete a criação quando o resultado do lote é incerto", async () => {
  rpc.mockResolvedValueOnce({ error: { message: "connection lost" } });
  expect(await createPostsFromLinks(input)).toMatchObject({ ok: false });
  expect(rpc).toHaveBeenCalledTimes(1);
});
