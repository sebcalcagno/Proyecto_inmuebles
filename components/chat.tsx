"use client";

import { useEffect, useRef, useState } from "react";
import { useEveAgent, type EveMessagePart } from "eve/react";

const STORAGE_KEY = "bp_chat_session";

type Pending = { name: string; dataUrl: string; mediaType: string };

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** Downscales photos so they stay under the model's 3 MiB image limit. */
async function toDataUrl(file: File): Promise<Pending> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return { name: file.name, dataUrl: canvas.toDataURL("image/jpeg", 0.85), mediaType: "image/jpeg" };
}

export function Chat() {
  const [saved] = useState(() => (typeof window === "undefined" ? undefined : loadSaved()));
  const agent = useEveAgent({
    initialSession: saved,
    resume: !!saved,
    onSessionChange: (session) => {
      try {
        if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      } catch {
        // storage unavailable: the conversation just won't survive a reload
      }
    },
  });
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Pending[]>([]);
  const [recording, setRecording] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const busy = agent.status === "resuming";

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [agent.messages]);

  async function submit() {
    const message = text.trim();
    if ((!message && files.length === 0) || busy) return;
    const content = files.length
      ? [
          ...(message ? [{ type: "text" as const, text: message }] : [{ type: "text" as const, text: "Mirá estas fotos de lo que me gusta." }]),
          ...files.map((f) => ({ type: "file" as const, data: f.dataUrl, mediaType: f.mediaType, filename: f.name })),
        ]
      : message;
    setText("");
    setFiles([]);
    await agent.send(content);
  }

  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setNote("Transcribiendo…");
        const form = new FormData();
        form.set("audio", new Blob(chunks, { type: rec.mimeType }), "nota.webm");
        const res = await fetch("/api/transcribe", { method: "POST", body: form });
        const json = (await res.json()) as { text?: string; error?: string };
        if (json.text) {
          setText((t) => (t ? `${t} ${json.text}` : json.text!));
          setNote(null);
        } else setNote(`No pude transcribir: ${json.error ?? res.status}`);
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
      setNote("Grabando… tocá de nuevo para terminar.");
    } catch {
      setNote("No tengo acceso al micrófono.");
    }
  }

  return (
    <div className="card flex h-[calc(100vh-10rem)] flex-col">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-2 text-sm">
        <span className="text-stone-600">Contale qué buscás: barrio, presupuesto, tipo… o mandale fotos de casas que te gustan.</span>
        <button
          className="text-stone-500 hover:text-stone-800"
          onClick={() => {
            try {
              localStorage.removeItem(STORAGE_KEY);
            } catch {}
            agent.newSession();
          }}
        >
          Nueva conversación
        </button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {agent.messages.length === 0 && (
          <div className="mx-auto mt-10 max-w-md text-center text-sm text-stone-500">
            Ejemplo: “Busco un PH luminoso con patio en Palermo o Villa Crespo, hasta 180 mil dólares, 3 ambientes.”
          </div>
        )}
        {agent.messages.filter(hasContent).map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] space-y-1.5 rounded-2xl px-3.5 py-2 text-sm ${m.role === "user" ? "bg-brand-600 text-white" : "bg-stone-100 text-stone-900"}`}>
              {m.parts.map((p, i) => (
                <Part key={("id" in p && p.id) || i} part={p} />
              ))}
              {m.metadata?.status === "failed" && <p className="text-xs text-red-200">No se pudo enviar.</p>}
            </div>
          </div>
        ))}
        {agent.error && <p className="text-sm text-red-700">{agent.error.message}</p>}
        <div ref={bottom} />
      </div>
      <form
        className="space-y-2 border-t border-stone-200 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {files.length > 0 && (
          <div className="flex gap-2">
            {files.map((f, i) => (
              <div key={i} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.dataUrl} alt="" className="h-14 w-14 rounded-lg object-cover" />
                <button type="button" className="absolute -top-1.5 -right-1.5 rounded-full bg-stone-800 px-1.5 text-xs text-white" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {note && <p className="text-xs text-stone-500">{note}</p>}
        <div className="flex items-end gap-2">
          <label className="btn-ghost cursor-pointer" title="Adjuntar fotos">
            📷
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={async (e) => {
                const picked = Array.from(e.target.files ?? []).slice(0, 4);
                setFiles([...files, ...(await Promise.all(picked.map(toDataUrl))).slice(0, 4 - files.length)]);
                e.target.value = "";
              }}
            />
          </label>
          <button type="button" className={`btn-ghost ${recording ? "border-red-400 text-red-600" : ""}`} onClick={toggleRecording} title="Nota de voz">
            {recording ? "⏹" : "🎤"}
          </button>
          <textarea
            className="input min-h-10 flex-1 resize-none"
            rows={1}
            value={text}
            disabled={busy}
            placeholder={busy ? "Retomando la conversación…" : "Escribí tu mensaje"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <button className="btn-primary" disabled={busy} type="submit">
            Enviar
          </button>
        </div>
      </form>
    </div>
  );
}

function hasContent(m: { role: string; parts: readonly EveMessagePart[]; metadata?: { status?: string } }) {
  if (m.role === "user") return true;
  return m.parts.some((p) => (p.type === "text" && p.text.trim()) || (p.type === "tool" && p.kind !== "control") || p.type === "interaction");
}

function Part({ part }: { part: EveMessagePart }) {
  switch (part.type) {
    case "text":
      return <p className="whitespace-pre-wrap">{renderInline(part.text)}</p>;
    case "file":
      return <p className="text-xs opacity-80">📎 {part.filename ?? part.mediaType}</p>;
    case "tool":
      if (part.kind === "control") return null;
      return (
        <p className="text-xs text-stone-500">
          {part.state === "completed" ? "✓" : part.state === "failed" ? "✗" : "…"} {part.label}
          {part.state === "failed" && part.error ? `: ${part.error.message}` : ""}
        </p>
      );
    case "interaction":
      return <p className="text-xs text-amber-700">El agente necesita una respuesta para seguir.</p>;
    default:
      return null;
  }
}

/** **bold** and bare links; the agent keeps formatting light. */
function renderInline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|https?:\/\/\S+)/g).map((chunk, i) => {
    if (chunk.startsWith("**") && chunk.endsWith("**")) return <b key={i}>{chunk.slice(2, -2)}</b>;
    if (/^https?:\/\//.test(chunk))
      return (
        <a key={i} href={chunk} className="underline" target="_blank" rel="noreferrer">
          {chunk}
        </a>
      );
    return chunk;
  });
}
