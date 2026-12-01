import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";

export const systemLogoPath = "_system/branding/navbar.webp";

export const getSystemLogo = unstable_cache(async () => {
  if (!serverEnv().serviceRoleKey) return null;
  const { data } = await createAdminClient().storage.from("workspace-files").download(systemLogoPath);
  if (!data) return null;
  return "data:image/webp;base64," + Buffer.from(await data.arrayBuffer()).toString("base64");
}, ["system-navbar-logo"], { tags: ["system-navbar-logo"], revalidate: 3600 });
