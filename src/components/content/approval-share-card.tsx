export function ApprovalShareCard({ url, label }: { url: string; label: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label}
    className="group block overflow-hidden rounded-xl bg-[#530b19] focus-visible:outline-2 focus-visible:outline-offset-2">
    {/* eslint-disable-next-line @next/next/no-img-element -- token-specific share artwork */}
    <img src={url + "/capa"} alt="" width={1200} height={630} className="block h-auto w-full" />
    <span className="flex items-center justify-between border-t border-white/15 px-4 py-2.5 text-sm font-medium text-[#fff1df]">
      {label}<span aria-hidden="true" className="ml-2 text-[#ffa044]">↗</span>
    </span>
  </a>;
}
