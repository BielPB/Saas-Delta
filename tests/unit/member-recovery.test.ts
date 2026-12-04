import { beforeEach, expect, it, vi } from "vitest";
import { sendMemberPasswordReset } from "@/app/app/colaboradores/actions";

const { context, member, eq, account, send } = vi.hoisted(() => ({
  context: vi.fn(), member: vi.fn(), eq: vi.fn(), account: vi.fn(), send: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getContext: context }));
vi.mock("@/lib/env", () => ({ serverEnv: () => ({ serviceRoleKey: "test" }) }));
vi.mock("@/lib/password-recovery", () => ({ sendRecoveryEmail: send }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ auth: { admin: { getUserById: account } } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({
  from: () => ({ select: () => ({ eq }) }),
}) }));

const id = "01000000-0000-4000-8000-000000000001";
beforeEach(() => {
  vi.resetAllMocks();
  context.mockResolvedValue({ roles: ["owner"], workspace: { id: "my-agency" } });
  eq.mockReturnValue({ eq, maybeSingle: member });
});

it("recusa administradores sem a função de proprietário", async () => {
  context.mockResolvedValue({ roles: ["admin"] });
  expect((await sendMemberPasswordReset(id)).ok).toBe(false);
  expect(account).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("limita a consulta à agência e recusa vínculos ausentes", async () => {
  member.mockResolvedValue({ data: null });
  expect((await sendMemberPasswordReset(id)).ok).toBe(false);
  expect(eq).toHaveBeenCalledWith("workspace_id", "my-agency");
  expect(eq).toHaveBeenCalledWith("id", id);
  expect(send).not.toHaveBeenCalled();
});

it("envia ao e-mail atual da conta vinculada e informa falhas de envio", async () => {
  member.mockResolvedValue({ data: { user_id: "target" } });
  account.mockResolvedValue({ data: { user: { email: "target@example.org" } } });
  send.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { status: 429 } });
  expect((await sendMemberPasswordReset(id)).ok).toBe(true);
  expect(account).toHaveBeenCalledWith("target");
  expect(send).toHaveBeenCalledWith("target@example.org");
  expect((await sendMemberPasswordReset(id)).ok).toBe(false);
});
