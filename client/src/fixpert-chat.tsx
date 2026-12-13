/* Fixpert chat panel — powered by the fixme-backend API (POST /api/chat).
 * Opens from the flying falcon button; the falcon freezes while it is open. */

import { useEffect, useRef, useState } from "react";
import { getLang } from "./i18n";

export type Msg = { role: "user" | "assistant"; content: string; images?: string[] };
type Attachment = { dataUrl: string; name: string };

export const LABELS = {
  en: { title: "Fixpert", subtitle: "Repair assistant · Morocco", placeholder: "Describe the problem…", send: "Send", close: "Close", attach: "Add photo", tooBig: "Image too large (25 MB max)", reset: "Reset chat", edit: "Edit", delete: "Delete", cancel: "Cancel", confirmDelete: "Delete this message and everything after it?", hint: "Enter = send · Shift+Enter = new line", welcome: "Hi! Describe your device and the problem. I can give verified prices in MAD and help you write a repair request.", error: "Assistant unavailable. Try again.", disclaimer: "Indicative answers — a technician confirms after inspection." },
  fr: { title: "Fixpert", subtitle: "Assistant réparation · Maroc", placeholder: "Décrivez le problème…", send: "Envoyer", close: "Fermer", attach: "Ajouter une photo", tooBig: "Photo trop grande (25 Mo max)", reset: "Réinitialiser le chat", edit: "Modifier", delete: "Supprimer", cancel: "Annuler", confirmDelete: "Supprimer ce message et tout ce qui suit ?", hint: "Entrée = envoyer · Maj+Entrée = nouvelle ligne", welcome: "Bonjour ! Décrivez votre appareil et le problème. Je peux donner des prix vérifiés en MAD et rédiger une demande.", error: "Assistant indisponible. Réessayez.", disclaimer: "Réponses indicatives — un technicien confirme après inspection." },
  ar: { title: "Fixpert", subtitle: "مساعد الإصلاح · المغرب", placeholder: "صف المشكلة…", send: "إرسال", close: "إغلاق", attach: "إضافة صورة", tooBig: "الصورة كبيرة جداً (25 ميغابايت كحد أقصى)", reset: "إعادة ضبط المحادثة", edit: "تعديل", delete: "حذف", cancel: "إلغاء", confirmDelete: "حذف هذه الرسالة وكل ما يليها؟", hint: "Enter = إرسال · Shift+Enter = سطر جديد", welcome: "مرحباً! صف الجهاز والمشكلة. يمكنني إعطاء أسعار موثقة بالدرهم ومساعدتك في كتابة طلب إصلاح.", error: "المساعد غير متاح. حاول مرة أخرى.", disclaimer: "إجابات تقديرية — يؤكدها الفني بعد الفحص." },
} as const;

function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export function FixpertChat({ open, onClose, messages: controlledMessages, setMessages: setControlledMessages }: { open: boolean; onClose: () => void; messages?: Msg[]; setMessages?: (m: Msg[] | ((prev: Msg[]) => Msg[])) => void }) {
  const lang = getLang();
  const l = LABELS[lang] ?? LABELS.en;
  const [internalMessages, setInternalMessages] = useState<Msg[]>([{ role: "assistant", content: l.welcome }]);
  const messages = controlledMessages ?? internalMessages;
  const setMessages = setControlledMessages ?? setInternalMessages;
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);
  const memo = useRef<{ draft: string; extraction: Record<string, string> }>({ draft: "", extraction: {} });
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const genRef = useRef(0); // ignore replies from requests started before a reset/edit/delete

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, open]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("click", close); window.removeEventListener("keydown", onKey); };
  }, [menu]);

  if (!open) return null;

  /* Resize/compress before sending: phone photos are often several MB,
     while the chatbot API accepts at most ~2 MB of base64 per image. */
  function prepareImage(file: File): Promise<Attachment> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1600;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) { URL.revokeObjectURL(url); reject(new Error("canvas")); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        URL.revokeObjectURL(url);
        resolve({ dataUrl, name: file.name || "photo.jpg" });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image")); };
      img.src = url;
    });
  }

  async function addFiles(files: File[]) {
    const room = 3 - attachments.length;
    if (room <= 0) return;
    const picked = files.filter((f) => f.type.startsWith("image/")).slice(0, room);
    if (!picked.length) return;
    if (picked.some((f) => f.size > 25_000_000)) { setFileError(l.tooBig); return; }
    setFileError("");
    try {
      const converted = await Promise.all(picked.map(prepareImage));
      setAttachments((prev) => [...prev, ...converted]);
    } catch {
      setFileError(l.error);
    }
  }

  function onFiles(e: React.ChangeEvent<HTMLInputElement>) {
    void addFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (files.length) {
      e.preventDefault(); // keep the image out of the text field
      void addFiles(files);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    void addFiles(Array.from(e.dataTransfer.files));
  }

  function resetChat() {
    genRef.current += 1;
    setMessages([{ role: "assistant", content: l.welcome }]);
    setInput("");
    setAttachments([]);
    setFileError("");
    setMenu(null);
    memo.current = { draft: "", extraction: {} };
  }

  function editAt(i: number) {
    const m = messages[i];
    if (!m || m.role !== "user") return;
    genRef.current += 1;
    setInput(m.content);
    setAttachments((m.images ?? []).map((src, j) => ({ dataUrl: src, name: `image-${j + 1}` })));
    setMessages(messages.slice(0, i));
    setMenu(null);
  }

  function deleteAt(i: number) {
    if (!window.confirm(l.confirmDelete)) { setMenu(null); return; }
    genRef.current += 1;
    setMessages(messages.slice(0, i));
    setMenu(null);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    const images = attachments.map((a) => a.dataUrl);
    if ((!text && !images.length) || busy) return;
    const next: Msg[] = [...messages, { role: "user", content: text, images }];
    setMessages(next);
    setInput("");
    setAttachments([]);
    setFileError("");
    setBusy(true);
    const gen = genRef.current;
    try {
      const res = await fetch("./chatbot/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: text,
          images,
          session_id: `fixme-web-${lang}`,
          draft: memo.current.draft,
          extraction: memo.current.extraction,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (genRef.current !== gen) return; // conversation changed while waiting
      memo.current = { draft: data.draft || "", extraction: data.extraction || {} };
      setMessages((m) => [...m, { role: "assistant", content: data.reply || l.error }]);
    } catch {
      if (genRef.current !== gen) return;
      setMessages((m) => [...m, { role: "assistant", content: l.error }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-label={l.title}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      className="fixpert-chat relative z-[45] flex h-[min(420px,60vh)] w-[min(320px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[calc(var(--radius)*1.4)] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--card-shadow-hover)]"
    >
      <div className="flex items-center gap-3 border-b border-[var(--border)] bg-[var(--forest-deep)] px-4 py-3 text-[var(--cream)]">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--orange)] text-sm font-extrabold text-[var(--on-orange)]">F</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold leading-tight">{l.title}</p>
          <p className="truncate text-[11px] opacity-80">{l.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={resetChat}
          aria-label={l.reset}
          title={l.reset}
          className="rounded-full p-1.5 hover:bg-white/10"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
        </button>
        <button type="button" onClick={onClose} aria-label={l.close} className="rounded-full px-2 py-1 text-lg leading-none hover:bg-white/10">×</button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              onContextMenu={m.role === "user" ? (e) => { e.preventDefault(); setMenu({ index: i, x: e.clientX, y: e.clientY }); } : undefined}
              className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 leading-relaxed ${
              m.role === "user"
                ? "bg-[var(--orange)] text-[var(--on-orange)]"
                : "border border-[#d7c49a] bg-[#f7f4e9] text-[#06231e]"
            }`}>
              {m.role === "user" ? (
                <>
                  {m.images && m.images.length > 0 && (
                    <span className="mb-1.5 flex flex-wrap gap-1">
                      {m.images.map((src, j) => (
                        <img key={j} src={src} alt="" className="h-16 w-16 rounded-lg border border-white/30 object-cover" />
                      ))}
                    </span>
                  )}
                  {m.content}
                </>
              ) : (
                <Rich text={m.content} />
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-[var(--dim)]">…</p>}
        <div ref={endRef} />
      </div>

      <form onSubmit={send} className="border-t border-[var(--border)] p-3">
        {attachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map((a, i) => (
              <span key={i} className="relative">
                <img src={a.dataUrl} alt={a.name} className="h-12 w-12 rounded-lg border border-[var(--border-strong)] object-cover" />
                <button
                  type="button"
                  aria-label={`${l.close} ${a.name}`}
                  onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
                  className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--orange)] text-[10px] font-extrabold leading-none text-[var(--on-orange)]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        {fileError && <p className="mb-1 text-[11px] text-red-600">{fileError}</p>}
        <input ref={fileRef} type="file" accept="image/*" multiple onChange={onFiles} className="hidden" aria-label={l.attach} />
        <label className="sr-only" htmlFor="fixpert-chat-input">{l.placeholder}</label>
        <textarea
          id="fixpert-chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (input.trim() || attachments.length) void send(e as unknown as React.FormEvent);
            }
          }}
          placeholder={l.placeholder}
          maxLength={2000}
          rows={2}
          className="block w-full resize-y rounded-2xl border-[1.5px] border-[var(--border-strong)] bg-[var(--bg)] px-3.5 py-2 text-sm leading-snug outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy || attachments.length >= 3}
            aria-label={l.attach}
            title={l.attach}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--border-strong)] text-[var(--text)] disabled:opacity-50"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </svg>
          </button>
          <span className="flex-1 text-center text-[10px] text-[var(--dim)]">{l.hint}</span>
          <button type="submit" disabled={busy || (!input.trim() && attachments.length === 0)} className="rounded-full bg-[var(--orange)] px-4 py-2 text-xs font-extrabold text-[var(--on-orange)] disabled:opacity-50">
            {l.send}
          </button>
        </div>
      </form>
      <p className="px-3 pb-2 text-center text-[10px] text-[var(--dim)]">{l.disclaimer}</p>

      {menu && (
        <div
          role="menu"
          className="fixed z-[60] w-36 overflow-hidden rounded-xl border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] p-1 text-sm shadow-[var(--card-shadow-hover)]"
          style={{ left: Math.min(menu.x, window.innerWidth - 150), top: Math.min(menu.y, window.innerHeight - 110) }}
          onClick={(e) => e.stopPropagation()}
        >
          <button type="button" role="menuitem" onClick={() => editAt(menu.index)} className="block w-full rounded-lg px-3 py-2 text-start hover:bg-[var(--orange)] hover:text-[var(--on-orange)]">
            {l.edit}
          </button>
          <button type="button" role="menuitem" onClick={() => deleteAt(menu.index)} className="block w-full rounded-lg px-3 py-2 text-start text-red-600 hover:bg-red-50">
            {l.delete}
          </button>
          <button type="button" role="menuitem" onClick={() => setMenu(null)} className="block w-full rounded-lg px-3 py-2 text-start text-[var(--dim)] hover:bg-[var(--bg)]">
            {l.cancel}
          </button>
        </div>
      )}
    </div>
  );
}
