import { afterEach, expect, it, vi } from "vitest";
import { readPagePosts } from "@/lib/meta";

afterEach(() => vi.unstubAllGlobals());

it("continues Instagram history without reloading Facebook or storing credential-bearing media URLs", async () => {
  const fetchGraph = vi.fn(async (url: URL) => {
    if (url.pathname.endsWith("/page")) return Response.json({ name: "Página", access_token: "page-token", instagram_business_account: {id:"ig",username:"cliente"} });
    expect(url.pathname).toBe("/v25.0/ig/media");
    expect(url.searchParams.get("after")).toBe("older");
    return Response.json({data:[{
      id:"video", timestamp:"2026-11-25T14:00:00Z", media_type:"VIDEO", like_count:0,
      thumbnail_url:"https://cdn.example/poster", media_url:"https://cdn.example/video?access_token=secret",
    }]});
  });
  vi.stubGlobal("fetch",fetchGraph);
  const batch = await readPagePosts("page","test-token",{instagram:"older"});
  expect(fetchGraph).toHaveBeenCalledTimes(2);
  expect(batch.publications[0]).toMatchObject({id:"video",network:"Instagram",likes:0,image:"https://cdn.example/poster"});
  expect(batch.publications[0].video).toBeUndefined();
  expect(JSON.stringify(batch)).not.toContain("token");
});
