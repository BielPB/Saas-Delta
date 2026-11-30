"use client";
import { VideoThumbnail } from "@/components/content/video-thumbnail";
import { useState } from "react";
import { ImageIcon } from "lucide-react";

type Preview = { url: string | null; video: string | null };

export function PostThumbnail({ media }: { media?: Preview }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = media?.url ?? media?.video;
  return (
    <span aria-hidden className="relative grid h-14 w-11 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-subtle ring-1 ring-inset ring-border">
      {src && src !== failed ? media?.url ? (
        // eslint-disable-next-line @next/next/no-img-element -- private signed URLs and external posters
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} className="size-full object-cover" />
      ) : (
        <VideoThumbnail src={src + "#t=0.1"} onError={() => setFailed(src)} className="size-full object-cover" />
      ) : <ImageIcon className="size-4" />}
    </span>
  );
}
