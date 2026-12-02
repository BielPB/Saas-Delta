import { Logo } from "@/components/logo";
import { isConfigured } from "@/lib/env";
import { SetupRequired } from "@/components/setup-required";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  if (!isConfigured()) return <SetupRequired />;
  return (
    <main className="ninne-access grid min-h-dvh lg:grid-cols-[1fr_minmax(0,520px)]">
      <aside className="ninne-board relative flex flex-col justify-between overflow-hidden px-6 py-7 text-[#f8eee0] lg:p-12">
        <Logo onDark />
        <p className="relative hidden max-w-lg text-5xl font-semibold leading-tight tracking-tight lg:block">
          O cavalo avança por onde ninguém espera.<br />A Ninne também.
        </p>
      </aside>
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">{children}</div>
      </div>
    </main>
  );
}
