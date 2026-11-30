"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { fail, type ActionResult } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

export async function restorePost(id: string): Promise<ActionResult> {
  const ctx = await requirePermission("contents.delete");
  const sb = await createClient();
  const { error } = await sb.rpc("restore_trashed_post", { p_ws: ctx.workspace.id, p_post: id });
  if (error) return fail(error);
  revalidatePath("/app", "layout");
  return { ok: true };
}
