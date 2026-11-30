import { beforeEach, expect, it, vi } from "vitest";
import { changePostsMonth } from "@/app/app/clientes/[id]/client-actions";

const { rpc, table, read } = vi.hoisted(() => {
  const read = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), in: vi.fn() };
  return { rpc: vi.fn(), table: vi.fn(() => read), read };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, from: table }) }));
vi.mock("@/lib/auth", () => ({ getContext: async () => ({ workspace: { id: "workspace" }, can: () => true }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const client = "ab100000-0000-4000-8000-000000000001";
const post = "ab100000-0000-4000-8000-000000000002";
const move = () => changePostsMonth(client, [post], "2026-12", "2027-02", null);
beforeEach(() => { vi.clearAllMocks(); });

it("moves via the calendar RPC when PostgREST cannot find the month RPC", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "PGRST202" } }).mockResolvedValueOnce({ error: null });
  read.in.mockResolvedValueOnce({ data: [{ id: post, title: "Reel", planned_publish_at: null, created_at: "2026-12-31T15:20:00Z", publication_status: "draft" }] });
  expect(await move()).toMatchObject({ ok: true, data: 1 });
  expect(read.eq).toHaveBeenCalledWith("client_id", client);
  expect(rpc).toHaveBeenLastCalledWith("move_publication", { p_content: post, p_at: "2027-02-28T15:20:00.000Z" });
});

it("does not retry a rejected monthly operation through another RPC", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "P0001", message: "permission_denied" } });
  expect(await move()).toMatchObject({ ok: false });
  expect(table).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("moves to the chosen local day and keeps the local posting time", async () => {
  read.in.mockResolvedValueOnce({ data: [{ id: post, title: "Reel", planned_publish_at: "2026-12-14T01:30:00Z", publication_status: "draft" }] });
  rpc.mockResolvedValueOnce({ error: null });
  expect(await changePostsMonth(client, [post], "2026-12", "2027-02", null, 10)).toMatchObject({ ok: true });
  expect(rpc).toHaveBeenCalledWith("move_publication", { p_content: post, p_at: "2027-02-11T01:30:00.000Z" });
});

it("rejects an impossible destination day before moving any post", async () => {
  expect(await changePostsMonth(client, [post], "2026-12", "2027-02", null, 29)).toMatchObject({ ok: false });
  expect(rpc).not.toHaveBeenCalled();
});
