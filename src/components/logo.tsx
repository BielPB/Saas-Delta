import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({ compact, className, onDark }: { compact?: boolean; className?: string; /** Surface is always dark: keep the lime logo in both themes. */ onDark?: boolean }) {
  const img = (
    <Image
      src="/brand/logo.png"
      alt={compact ? "Ninne CRM" : ""}
      width={800}
      height={224}
      priority
      className={cn("h-7 w-auto max-w-none", !onDark && "brightness-0 dark:brightness-100")}
    />
  );
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span className="block h-7 w-8 shrink-0 overflow-hidden">{img}</span>
      {!compact && <span className={cn("whitespace-nowrap font-semibold tracking-tight", onDark && "text-white")}>Ninne CRM</span>}
    </span>
  );
}
