"use client";

import { useEffect, useRef } from "react";

/** Fetch a first frame only when the thumbnail approaches the visible list. */
export function VideoThumbnail({ src, className, onError }: {
  src: string; className: string; onError?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      element.src = src;
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        element.src = src;
        observer.disconnect();
      }
    }, { rootMargin: "100px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [src]);
  return <video key={src} ref={ref} muted playsInline preload="metadata" aria-hidden className={className} onError={onError} />;
}
