"use server";
import { getContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/drive/crypto";
import { readInstagramReach, readPagePosts } from "@/lib/meta";
import { revalidatePath } from "next/cache";

export async function manageSocialPage(client: string, _previous: string, form: FormData) {
  const ctx = await getContext();
  const ws = ctx.workspace.id;
  const kind = form.get("action");
  if (!(kind === "match" ? ctx.can("publications.manage") : ctx.can("integrations.manage"))) return "Permissão insuficiente.";
  const sb = await createClient();
  const visible = await sb.from("clients").select("id").eq("workspace_id", ws).eq("id", client).maybeSingle();
  if (!visible.data) return "Cliente indisponível.";
  if (kind === "match") {
    const code = String(form.get("code") ?? "").trim();
    const content = code ? await sb.from("content_items").select("id")
      .eq("workspace_id", ws).eq("client_id", client).eq("code", code).is("archived_at", null).maybeSingle() : null;
    if (code && !content?.data) return "Nenhum conteúdo deste cliente tem esse código.";
    const { error } = await sb.rpc("link_social_publication", {
      p_link: form.get("id"), p_network: form.get("network"), p_remote: form.get("remote"), p_content: content?.data?.id ?? null,
    });
    if (error) return "Não foi possível associar o conteúdo.";
    revalidatePath("/app", "layout");
    return "Associação atualizada.";
  }
  const admin = createAdminClient();
  if (kind === "link") {
    const [account, id] = String(form.get("page")).split("/");
    const conn = await admin.from("meta_connections").select("pages").eq("workspace_id", ws).eq("account_id", account).maybeSingle();
    const page = (conn.data?.pages as { id: string; name: string; instagram_business_account?: { username?: string } }[] | undefined)?.find(p => p.id === id);
    if (!page) return "Página indisponível. Reconecte a conta em Integrações.";
    const { error } = await admin.from("social_client_pages").insert({ workspace_id: ws, client_id: client, account_id: account,
      page_id: id, page_name: page.name, instagram_username: page.instagram_business_account?.username ?? null });
    if (error) return error.code === "23505" ? "Esta Página já está vinculada a um cliente." : "Não foi possível vincular a Página.";
  } else {
    const id = String(form.get("id"));
    const { data: binding } = await admin.from("social_client_pages").select("account_id,page_id,cursors,revision").eq("workspace_id", ws).eq("client_id", client).eq("id", id).maybeSingle();
    if (!binding) return "Vínculo indisponível.";
    if (kind === "unlink") {
      const { error } = await admin.from("social_client_pages").delete().eq("workspace_id", ws).eq("client_id", client).eq("id", id);
      if (error) return "Não foi possível remover o vínculo.";
    } else if (kind === "sync" || kind === "more" || kind === "reach") {
      const { data: conn } = await admin.from("meta_connections").select("pages,token_encrypted,expires_at").eq("workspace_id", ws).eq("account_id", binding.account_id).maybeSingle();
      if (!conn || !(conn.pages as {id:string}[]).some(p => p.id === binding.page_id) || (conn.expires_at && Date.parse(conn.expires_at) <= Date.now())) return "Reconecte a conta em Integrações para atualizar esta Página.";
      try {
        if (kind === "reach") {
          const remote = String(form.get("remote"));
          const publication = admin.from("social_publications");
          const owned = await publication.select("remote_id").eq("page_link",id).eq("network","Instagram").eq("remote_id",remote).maybeSingle();
          if (!owned.data) return "Publicação indisponível.";
          let reach;
          try { reach = await readInstagramReach(remote,decrypt(conn.token_encrypted)); }
          catch { return "Insights indisponíveis. Confira a permissão instagram_manage_insights e a elegibilidade da publicação na Meta."; }
          if (reach === null) return "A Meta ainda não disponibilizou o alcance desta publicação.";
          const {error} = await publication.update({reach,insights_at:new Date().toISOString()})
            .eq("page_link",id).eq("network","Instagram").eq("remote_id",remote);
          if (error) return "Não foi possível salvar o alcance.";
          revalidatePath(`/app/clientes/${client}`);
          return "Alcance atualizado.";
        }
        if (kind === "more" && !Object.keys(binding.cursors).length) return "Histórico completo.";
        const snapshot = await readPagePosts(binding.page_id, decrypt(conn.token_encrypted), kind === "more" ? binding.cursors : undefined);
        const {error} = await admin.rpc("store_social_batch",{p_link:id,p_rev:binding.revision,p_batch:snapshot,p_more:kind==="more"});
        if (error) return "Não foi possível salvar a sincronização. Atualize a página e tente novamente.";
      } catch { return "Falha ao consultar a Meta. Confira a autorização em Integrações e tente novamente."; }
    } else return "Operação inválida.";
  }
  revalidatePath(`/app/clientes/${client}`);
  return kind === "sync" || kind === "more" ? "Publicações atualizadas." : kind === "link" ? "Página vinculada. Clique em atualizar publicações." : "Vínculo removido.";
}
