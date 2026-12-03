import { cache } from "react";
import { notFound } from "next/navigation";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/utils";

export const getClientRecord = cache(async (id: string) => {
  if (!isUuid(id)) notFound();
  const ctx = await getContext();
  const sb = await createClient();
  const { data: client } = await sb.from("clients").select("*").eq("id", id).eq("workspace_id", ctx.workspace.id).maybeSingle();
  if (!client) notFound(); // RLS: not allocated => invisible => 404 (no existence leak)
  return { ctx, sb, client };
});
