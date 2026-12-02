"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import * as tus from "tus-js-client";
import { Check, FileUp, Loader2, Pause, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBrowserClient } from "@/lib/supabase/browser";
import { bytes } from "@/lib/format";
import { storagePath, cn } from "@/lib/utils";
import { findDuplicate, registerAsset } from "@/app/app/conteudos/actions";

// Supabase Free caps each upload at 50 MB (the bucket allows 5 GB on paid plans).
// Raise NEXT_PUBLIC_MAX_UPLOAD_MB after upgrading; until then large videos go through a Google Drive link.
export const MAX_UPLOAD_BYTES = Math.min(5 * 1024, Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) || 50) * 1024 ** 2;
const ACCEPT: Record<string, string> = {
  video: "video/mp4,video/quicktime,video/webm,video/x-matroska",
  image: "image/jpeg,image/png,image/webp,image/heic,image/gif",
  any: "video/mp4,video/quicktime,video/webm,video/x-matroska,image/jpeg,image/png,image/webp,image/heic,image/gif,application/pdf,text/plain,application/zip",
};

type Category = "raw" | "edited_video" | "cover" | "image" | "carousel" | "script" | "document" | "approved" | "brand";
export interface SavedSlide { id: string; name: string; size: number | null; thumbnail: string | null }

interface Item {
  key: string; name: string; size: number | null; file?: File; thumbnail?: string | null; progress: number; status: "checking" | "duplicate" | "uploading" | "paused" | "done" | "error";
  error?: string; upload?: tus.Upload; assetId?: string; duplicateOf?: { id: string; name: string };
}

function SlideThumbnail({ item }: { item: Item }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!item.file || !image.current || !item.file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(item.file);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [item.file]);
  if (!item.file && !item.thumbnail) return null;
  // eslint-disable-next-line @next/next/no-img-element -- Local object URLs and private thumbnails.
  return <img ref={image} src={item.thumbnail ?? undefined} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }} className="size-10 shrink-0 rounded object-contain" />;
}

async function probe(file: File): Promise<{ width?: number; height?: number; duration?: number }> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("video/")) {
      return await new Promise((res) => {
        const v = document.createElement("video");
        v.preload = "metadata";
        v.onloadedmetadata = () => res({ width: v.videoWidth || undefined, height: v.videoHeight || undefined, duration: Number.isFinite(v.duration) ? v.duration : undefined });
        v.onerror = () => res({});
        v.src = url;
      });
    }
    if (file.type.startsWith("image/")) {
      return await new Promise((res) => {
        const i = new Image();
        i.onload = () => res({ width: i.naturalWidth, height: i.naturalHeight });
        i.onerror = () => res({});
        i.src = url;
      });
    }
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Resumable upload (TUS) straight to Supabase Storage with the user's JWT.
 * Interrupted uploads resume from the last 6 MB chunk (tus fingerprint).
 */
export function Uploader({ workspaceId, clientId, serviceId, category, accept = "any", multiple, onUploaded, onBusyChange, initialSlides, compact }: {
  workspaceId: string;
  clientId: string | null;
  serviceId?: string | null;
  category: Category;
  accept?: "video" | "image" | "any";
  multiple?: boolean;
  onUploaded: (assetIds: string[]) => void;
  onBusyChange?: (busy: boolean) => void;
  initialSlides?: SavedSlide[];
  compact?: boolean;
}) {
  const [items, setItems] = useState<Item[]>(() => (initialSlides ?? []).map(slide => ({
    key: slide.id, assetId: slide.id, name: slide.name, size: slide.size, thumbnail: slide.thumbnail, status: "done", progress: 100,
  })));
  const [selectionError, setSelectionError] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef<string[]>([]);
  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  useEffect(() => {
    const busy = items.some(x => x.status !== "done" && x.status !== "error");
    onBusyChange?.(busy || items.some(x => x.status === "error"));
    if (busy) return;
    const ids = [...new Set(items.flatMap(x => x.assetId ? [x.assetId] : []))];
    if (ids.join() === done.current.join()) return;
    done.current = ids;
    onUploaded(ids);
  }, [items, onUploaded, onBusyChange]);

  const start = useCallback(async (item: Item) => {
    if (!item.file) return;
    const file = item.file;
    const sb = getBrowserClient();
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) { patch(item.key, { status: "error", error: "Sessão expirada. Entre novamente." }); return; }
    const meta = await probe(file);
    const objectName = storagePath(workspaceId, clientId, crypto.randomUUID(), file.name);
    const upload = new tus.Upload(file, {
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 2000, 5000, 10000, 20000, 30000],
      headers: { authorization: `Bearer ${token}`, "x-upsert": "false" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024, // Supabase requires exactly 6 MB chunks
      metadata: { bucketName: "workspace-files", objectName, contentType: file.type || "application/octet-stream", cacheControl: "3600" },
      onProgress: (sent, total) => patch(item.key, { progress: Math.round((sent / total) * 100), status: "uploading" }),
      onError: (err) => {
        const msg = /413|too large/i.test(String(err)) ? "Arquivo maior que o limite do armazenamento." :
          /403|row-level/i.test(String(err)) ? "Sem permissão para enviar para este cliente." : "Falha no envio. Use “Retomar” para continuar de onde parou.";
        patch(item.key, { status: "error", error: msg });
      },
      onSuccess: async () => {
        const r = await registerAsset({
          path: objectName, name: file.name, mime: file.type || "application/octet-stream", size: file.size,
          client_id: clientId, service_id: serviceId ?? null, category,
          width: meta.width ?? null, height: meta.height ?? null, duration: meta.duration ?? null,
        });
        if (r.ok && r.data) {
          patch(item.key, {status:"done", progress:100, assetId:r.data.id});
        } else patch(item.key, { status: "error", error: r.ok ? "Erro ao registrar arquivo." : r.error });
      },
    });
    const previous = await upload.findPreviousUploads();
    if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
    patch(item.key, { upload, status: "uploading" });
    upload.start();
  }, [workspaceId, clientId, serviceId, category]);

  const addFiles = async (files: FileList | File[]) => {
    if (category === "carousel" && items.length + files.length > 60) {
      setSelectionError("O carrossel comporta até 60 fotos. Selecione menos arquivos.");
      return;
    }
    setSelectionError("");
    const list = Array.from(files).slice(0, category === "carousel" ? 60 : multiple ? 30 : 1);
    const allowed = ACCEPT[accept].split(",");
    const batch = list.map(file => ({key:crypto.randomUUID(), name:file.name, size:file.size, file, progress:0, status:"checking" as const}));
    setItems(xs => [...xs, ...batch]);
    for (const item of batch) {
      const { file, key } = item;
      if (!allowed.includes(file.type)) {
        patch(key, {status:"error", error:"Formato não aceito."});
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        patch(key, {status:"error", error:`O limite é ${bytes(MAX_UPLOAD_BYTES)} por arquivo.`});
        continue;
      }
      const dup = await findDuplicate(clientId, file.name, file.size);
      if (dup) patch(key, { status: "duplicate", duplicateOf: dup });
      else void start(item);
    }
  };

  function moveSlide(index: number, offset: number) {
    setItems(current => {
      const next = [...current];
      const target = index + offset;
      if (!next[index] || !next[target]) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files); }}
        className={cn("flex flex-col items-center justify-center rounded-md border border-dashed border-border-strong bg-surface-2/50 text-center transition-colors",
          compact ? "px-3 py-4" : "px-4 py-8", drag && "border-fg bg-accent-soft")}
      >
        <FileUp className="mb-2 size-5 text-muted" aria-hidden />
        <p className="text-sm">Arraste {multiple ? "arquivos" : "o arquivo"} aqui ou{" "}
          <button type="button" className="font-medium underline underline-offset-4" onClick={() => input.current?.click()}>selecione</button>
        </p>
        <p className="mt-1 text-xs text-muted">Até {bytes(MAX_UPLOAD_BYTES)} por arquivo. Maior que isso: use um link do Google Drive.</p>
        <input ref={input} type="file" hidden accept={ACCEPT[accept]} multiple={multiple} onChange={e => { if (e.target.files) void addFiles(Array.from(e.target.files)); e.target.value = ""; }} />
      </div>
      {selectionError && <p role="alert" className="text-xs text-[var(--tone-danger-fg)]">{selectionError}</p>}
      {items.length > 0 && (
        <ul className="space-y-1.5" aria-live="polite">
          {items.map((it, index) => (
            <li key={it.key} className="rounded-md border border-border px-3 py-2">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                {category === "carousel" && <SlideThumbnail item={it} />}
                <span className="min-w-0 flex-1 wrap-anywhere whitespace-normal" title={it.name}>
                  {category === "carousel" && <span className="mr-2 font-semibold">{index === 0 ? "1 · Capa" : index + 1}</span>}
                  {it.name}
                </span>
                {(it.status === "done" || it.status === "duplicate") && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--tone-success-fg)]">
                    <Check size={14} aria-hidden />
                    {it.status === "duplicate" || !it.file || it.assetId === it.duplicateOf?.id ? "Já enviado" : "Enviado"}
                  </span>
                )}
                {it.size !== null && <span className="tabular shrink-0 text-xs text-muted">{bytes(it.size)}</span>}
                {category === "carousel" && <>
                  <Button size="icon-sm" variant="ghost" disabled={index === 0} aria-label={`Mover foto ${index + 1} para cima`} onClick={() => moveSlide(index, -1)}>↑</Button>
                  <Button size="icon-sm" variant="ghost" disabled={index === items.length - 1} aria-label={`Mover foto ${index + 1} para baixo`} onClick={() => moveSlide(index, 1)}>↓</Button>
                </>}
                {it.status === "uploading" && <Button size="icon-sm" variant="ghost" aria-label="Pausar" onClick={() => { it.upload?.abort(); patch(it.key, { status: "paused" }); }}><Pause /></Button>}
                {(it.status === "paused" || (it.status === "error" && it.upload)) && <Button size="icon-sm" variant="ghost" aria-label="Retomar" onClick={() => { it.upload?.start(); patch(it.key, { status: "uploading", error: undefined }); }}><Play /></Button>}
                {it.status === "done" && category === "carousel" && <Button size="icon-sm" variant="ghost" aria-label={`Retirar ${it.name} do carrossel`} onClick={() => setItems(xs => xs.filter(x => x.key !== it.key))}><X /></Button>}
                {it.status !== "done" && <Button size="icon-sm" variant="ghost" aria-label="Cancelar envio" onClick={() => { it.upload?.abort(true); setItems((xs) => xs.filter((x) => x.key !== it.key)); }}><X /></Button>}
              </div>
              {(it.status === "uploading" || it.status === "paused") && (
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={it.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Envio de ${it.name}`}>
                  <div className="h-full bg-fg/70 transition-[width]" style={{ width: `${it.progress}%` }} />
                </div>
              )}
              {it.status === "checking" && <p className="mt-1 flex items-center gap-1 text-xs text-muted"><Loader2 className="size-3 animate-spin" /> Verificando duplicidade…</p>}
              {it.status === "duplicate" && it.duplicateOf && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[var(--tone-warning-fg)]">Já existe um arquivo com este nome e tamanho.</span>
                  <Button size="sm" onClick={() => { patch(it.key, { status: "done", progress: 100, assetId: it.duplicateOf!.id }); }}>Usar existente</Button>
                  <Button size="sm" variant="ghost" onClick={() => void start(it)}>Enviar mesmo assim</Button>
                </div>
              )}
              {it.status === "paused" && <p className="mt-1 text-xs text-muted">Pausado em {it.progress}%.</p>}
              {it.error && <p className="mt-1 text-xs text-[var(--tone-danger-fg)]">{it.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
