import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as connect } from "@/app/api/drive/connect/route";
import { GET as callback } from "@/app/api/drive/callback/route";
import { exchangeCode } from "@/lib/drive/google";

const origin = "https://saasdelta.vercel.app";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-host": "saasdelta.vercel.app", "x-forwarded-proto": "https" }),
}));
vi.mock("@/lib/auth", () => ({ getContext: async () => ({ workspace: { id: "ws" }, can: () => true }) }));
vi.mock("@/lib/env", () => ({ integrations: { drive: () => true }, serverEnv: () => ({ googleClientId: "test-client" }) }));
vi.mock("@/lib/drive/google", async original => ({
  ...await original<typeof import("@/lib/drive/google")>(), exchangeCode: vi.fn().mockResolvedValue({}),
}));

it("uses the browser's Drive callback for both OAuth steps even if the configured app URL differs", async () => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://another.example");
  try {
    const res = await connect(new NextRequest(origin + "/api/drive/connect"));
    const google = new URL(res.headers.get("location")!);
    const uri = origin + "/api/drive/callback";
    expect(google.searchParams.get("redirect_uri")).toBe(uri);
    const req = new NextRequest(uri + "?code=test&state=" + google.searchParams.get("state"));
    req.cookies.set("df_drive_oauth", res.cookies.get("df_drive_oauth")!.value);
    await callback(req);
    expect(exchangeCode).toHaveBeenCalledWith("test", uri);
  } finally {
    vi.unstubAllEnvs();
  }
});
