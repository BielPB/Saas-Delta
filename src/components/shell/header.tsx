"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { Bell, Check, LogOut, Moon, Sun, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/primitives";
import { Menu, MenuItem } from "@/components/ui/overlay";
import { getBrowserClient } from "@/lib/supabase/browser";
import { switchWorkspace } from "@/app/app/actions";
import { signOut } from "@/app/(auth)/actions";

/** The theme lives on <html class="dark">; observe it as an external store. */
function subscribeTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}

export function Header({ lightBar, brand, unread: initialUnread, user, workspace, workspaces }: {
  lightBar: boolean;
  brand: ReactNode;
  unread: number;
  user: { id: string; name: string; email: string; avatar: string | null };
  workspace: { id: string; name: string };
  workspaces: Array<{ id: string; name: string }>;
}) {
  const [base, setBase] = useState(initialUnread);
  const [extra, setExtra] = useState(0);
  if (base !== initialUnread) { setBase(initialUnread); setExtra(0); }
  const unread = base + extra;
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.classList.contains("dark"), () => false);
  const [, start] = useTransition();
  const router = useRouter();

  // Realtime: new notifications for this user bump the counter and refresh server data.
  useEffect(() => {
    const sb = getBrowserClient();
    const ch = sb.channel(`notifications:${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        () => { setExtra((n) => n + 1); router.refresh(); })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [user.id, router]);

  const toggleTheme = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("df-theme", next ? "dark" : "light"); } catch {}
  };

  const iconTone = lightBar ? "text-zinc-700 hover:bg-black/10 hover:text-black" : "text-zinc-300 hover:bg-white/10 hover:text-white";
  return (
    // Installed app on iPhone: the bar sits below the clock/notch (safe-area padding on top).
    <header className={`sticky top-0 z-40 flex min-h-[calc(3rem+env(safe-area-inset-top))] items-center gap-1.5 border-b ${lightBar ? "border-zinc-200 bg-[#f7f6f3] text-zinc-900" : "border-white/10 bg-[var(--navigation-bg)] text-white"} px-2 pt-[env(safe-area-inset-top)] sm:gap-2 sm:px-4`}>
      {brand}
      <div className="flex-1" />

      <Link href="/app/notificacoes" aria-label={`Notificações${unread ? `, ${unread} não lidas` : ""}`}
        className={`relative inline-flex size-8 shrink-0 items-center justify-center rounded-md ${iconTone} pointer-coarse:size-9`}>
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-accent ring-2 ring-surface" aria-hidden />}
      </Link>

      <Button variant="ghost" size="icon-sm" className={iconTone} onClick={toggleTheme} aria-label={dark ? "Usar tema claro" : "Usar tema escuro"}>
        {dark ? <Sun /> : <Moon />}
      </Button>

      <Menu label="Menu da conta" trigger={(p) => (
        <button type="button" {...p} className="flex shrink-0 items-center justify-center rounded-full focus-visible:outline-2 pointer-coarse:size-9"><Avatar name={user.name} src={user.avatar} size={28} /></button>
      )}>
        {(close) => (
          <>
            <div className="border-b border-border px-2.5 pb-2 pt-1.5">
              <p className="wrap-anywhere whitespace-normal text-sm font-medium">{user.name}</p>
              <p className="wrap-anywhere whitespace-normal text-xs text-muted">{user.email}</p>
            </div>
            {workspaces.length > 1 && <div className="border-b border-border py-1">
              {workspaces.map(w => <MenuItem key={w.id} onSelect={() => { close(); start(() => switchWorkspace(w.id)); }}>
                {w.id === workspace.id ? <Check /> : <span className="size-4" />} {w.name}
              </MenuItem>)}
            </div>}
            <div className="pt-1">
              <MenuItem onSelect={() => { close(); router.push("/app/conta"); }}><User /> Minha conta</MenuItem>
              <MenuItem onSelect={() => { close(); start(() => signOut()); }}><LogOut /> Sair</MenuItem>
            </div>
          </>
        )}
      </Menu>
    </header>
  );
}
