"use client";

import { useEffect, useRef, useState } from "react";
import { Expand, Loader2, Minimize, Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import "./review-player.css";

function clock(seconds: number) {
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  return (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` : String(m)) + ":" + String(s % 60).padStart(2, "0");
}

export function ReviewPlayer({ src, aspect, poster, priority }: { priority: boolean; src: string; aspect: string; poster?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [videoAspect, setVideoAspect] = useState<string>();
  const [speed, setSpeed] = useState(1);
  const [full, setFull] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const element = video.current;
    if (priority || !element || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        element.preload = "metadata";
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [priority, src]);

  function reveal() {
    clearTimeout(timer.current);
    setHidden(false);
    if (video.current && !video.current.paused) {
      timer.current = setTimeout(() => {
        if (!root.current?.querySelector(":focus-visible")) setHidden(true);
      }, 3000);
    }
  }
  useEffect(() => {
    const sync = () => { setFull(document.fullscreenElement === root.current); setExpanded(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setExpanded(false); };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", escape);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  async function toggleFull() {
    if (document.fullscreenElement === root.current) return document.exitFullscreen();
    if (expanded) return setExpanded(false);
    setExpanded(true); // Fill the viewport while the browser negotiates native fullscreen.
    await root.current?.requestFullscreen?.().catch(() => {});
  }
  async function play() {
    const v = video.current!;
    if (!v.paused) { v.pause(); return; }
    if (error) { setError(false); v.load(); }
    setWaiting(true);
    try { await v.play(); }
    catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setError(true); setWaiting(false); }
  }
  function seek(value: number) {
    if (!duration) return;
    const next = Math.min(duration, Math.max(0, value));
    video.current!.currentTime = next;
    setTime(next);
    reveal();
  }
  return <div className="review-player" ref={root} data-expanded={expanded} data-idle={hidden && playing && !error}
    onPointerMove={reveal} onPointerDown={reveal} onFocus={reveal} onKeyDown={reveal}>
    <div className="review-screen" style={{ aspectRatio: videoAspect ?? aspect }}>
      <video ref={video} src={src} poster={poster} playsInline preload={priority ? "metadata" : "none"} controlsList="nodownload noremoteplayback"
        disablePictureInPicture disableRemotePlayback onClick={reveal}
        onPlaying={() => { setPlaying(true); setWaiting(false); reveal(); }}
        onPause={() => { setPlaying(false); setHidden(false); setWaiting(false); clearTimeout(timer.current); }}
        onWaiting={() => setWaiting(true)} onCanPlay={() => setWaiting(false)}
        onError={() => { setError(true); setWaiting(false); setPlaying(false); }}
        onDurationChange={e => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
        onResize={e => {
          const { videoWidth, videoHeight } = e.currentTarget;
          if (videoWidth && videoHeight) setVideoAspect(`${videoWidth} / ${videoHeight}`);
        }} />
    </div>
    <div className="review-controls" role="group" aria-label="Controles do vídeo">
      {error && <p role="alert">Não foi possível reproduzir este vídeo. Tente novamente ou avise a agência.</p>}
      <div className="review-progress">
        <input type="range" min="0" max={duration || 1} step="any" value={Math.min(time, duration)} disabled={!duration}
          aria-label="Posição do vídeo" aria-valuetext={clock(time)} onChange={e => seek(Number(e.target.value))}/>
        <span>{clock(time)} / {clock(duration)}</span>
      </div>
      <div className="review-tools">
        <button type="button" aria-label={playing ? "Pausar" : error ? "Tentar novamente" : "Reproduzir"} onClick={play}>
          {waiting ? <Loader2 className="animate-spin"/> : playing ? <Pause/> : <Play/>}
        </button>
        <button type="button" aria-label="Retroceder 10 segundos" disabled={!duration} onClick={() => seek(video.current!.currentTime - 10)}><RotateCcw/><small>10</small></button>
        <button type="button" aria-label="Avançar 10 segundos" disabled={!duration} onClick={() => seek(video.current!.currentTime + 10)}><RotateCw/><small>10</small></button>
        <select aria-label="Velocidade de reprodução" value={speed} onChange={e => { const rate = Number(e.target.value); video.current!.playbackRate = rate; setSpeed(rate); }}>
          {[0.5, 1, 1.5, 2].map(n => <option key={n} value={n}>{n}×</option>)}
        </select>
        <button type="button" aria-label={full || expanded ? "Sair da tela cheia" : "Tela cheia"} onClick={toggleFull}>{full || expanded ? <Minimize/> : <Expand/>}</button>
      </div>
    </div>
  </div>;
}
