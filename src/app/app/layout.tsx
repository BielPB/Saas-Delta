import { getContext, sectionPermissions, type Permission } from "@/lib/auth";
import { googleApiKey, isConfigured } from "@/lib/env";
import { DriveKeyProvider } from "@/components/content/link-embed";
import { createClient } from "@/lib/supabase/server";
import { clientNav, signPaths } from "@/lib/data";
import { getSystemLogo } from "@/lib/system-logo";
import { brandCss } from "@/lib/brand";
import { SetupRequired } from "@/components/setup-required";
import { Shell, type NavSection } from "@/components/shell/shell";

const nav: Array<{ title: string; items: Array<{ href: string; label: string; icon: string; perm?: Permission | Permission[] }> }> = [
  { title: "Principal", items: [
    { href: "/app", label: "Visão geral", icon: "layout" },
    { href: "/app/minhas-tarefas", label: "Minhas demandas", icon: "check" },
    { href: "/app/tarefas", label: "Tarefas da equipe", icon: "list", perm: sectionPermissions.tarefas },
    { href: "/app/pipeline", label: "Pipeline", icon: "kanban" },
    { href: "/app/calendario", label: "Calendário", icon: "calendar" },
    { href: "/app/aprovacoes", label: "Aprovações", icon: "stamp", perm: "approvals.manage" },
  ] },
  { title: "Mais", items: [
    { href: "/app/conteudos", label: "Todos os conteúdos", icon: "film" },
    { href: "/app/arquivos", label: "Arquivos", icon: "folder" },
    { href: "/app/colaboradores", label: "Equipe", icon: "users", perm: sectionPermissions.colaboradores },
    { href: "/app/relatorios", label: "Relatórios", icon: "chart", perm: "reports.view" },
    { href: "/app/produtividade", label: "Produtividade", icon: "gauge", perm: sectionPermissions.produtividade },
    { href: "/app/atividade", label: "Atividade", icon: "activity" },
    { href: "/app/notificacoes", label: "Notificações", icon: "bell" },
    { href: "/app/integracoes", label: "Integrações", icon: "plug", perm: sectionPermissions.integracoes },
    { href: "/app/configuracoes", label: "Configurações", icon: "settings" },
    { href: "/app/conta", label: "Minha conta", icon: "user" },
  ] },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!isConfigured()) return <SetupRequired />;
  const ctx = await getContext();
  const sb = await createClient();
  // Independent queries: run them together (each round trip to Supabase costs ~140 ms).
  const logoPath = ctx.workspace.logo_path;
  const [{ count }, clientsNav, headerLogo] = await Promise.all([
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspace.id).is("read_at", null),
    clientNav(ctx.workspace.id),
    logoPath ? signPaths([logoPath], 3600).then(urls => urls.get(logoPath) ?? getSystemLogo()) : getSystemLogo(),
  ]);

  const sections: NavSection[] = nav
    .map((s) => ({
      title: s.title,
      items: s.items
        .filter((i) => !i.perm || (Array.isArray(i.perm) ? i.perm.some((p) => ctx.can(p)) : ctx.can(i.perm)))
        .map(({ href, label, icon }) => ({ href, label, icon })),
    }))
    .filter((s) => s.items.length > 0);

  return (
    <>
    <style dangerouslySetInnerHTML={{ __html: brandCss(ctx.workspace.brand_color) }} />
    <Shell
      sections={sections}
      headerLogo={headerLogo}
      clientsNav={clientsNav}
      canManageClients={ctx.can("clients.manage")}
      unread={count ?? 0}
      user={{ id: ctx.user.id, name: ctx.profile.full_name || "Colaborador", email: ctx.profile.email ?? "", avatar: ctx.profile.avatar_url }}
      workspace={{ id: ctx.workspace.id, name: ctx.workspace.name }}
      workspaces={ctx.workspaces.map((w) => ({ id: w.id, name: w.name }))}
    >
      <DriveKeyProvider value={googleApiKey()}>{children}</DriveKeyProvider>
    </Shell>
    </>
  );
}
