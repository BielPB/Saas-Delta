import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({ compact, className, onDark }: { compact?: boolean; className?: string; onDark?: boolean }) {
  return <span className={cn("relative inline-flex items-center gap-2", className)}>
    <Image src="/brand/ninne-navbar.webp" alt={compact ? "Ninne CRM" : ""} width={200} height={160}
      priority className={cn("h-9 w-auto", !onDark && "brightness-0 dark:brightness-100")} />
    {!compact && <span className="whitespace-nowrap font-semibold tracking-tight">Ninne CRM</span>}
  </span>;
}
