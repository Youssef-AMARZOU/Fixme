// Local dev server (NOT intended for GitHub / production).
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { mkdirSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { Actions } from "./server/src/actions";

const ROOT = import.meta.dir;
const sqlite = new Database(join(ROOT, "app.db"));
sqlite.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
const db = drizzle(sqlite);

for (const file of [
  "0001_initial.sql",
  "0002_fixme_core_tables.sql",
  "0003_add_profile_photo_and_password_reset.sql",
  "0004_remove_demo_wording_from_stored_accounts.sql",
]) {
  const path = join(ROOT, "drizzle", file);
  if (!existsSync(path)) continue;
  const sql = await Bun.file(path).text();
  for (const statement of sql.split("--> statement-breakpoint")) {
    const trimmed = statement.trim();
    if (trimmed) {
      try { sqlite.exec(trimmed); } catch (e) {
        if (!String(e).includes("already exists") && !String(e).includes("duplicate column")) console.error(file, e);
      }
    }
  }
}

const BLOBS = join(ROOT, "blobs");
mkdirSync(BLOBS, { recursive: true });

const ctx = {
  db: <T,>(): T => db as unknown as T,
  blobs: {
    async getUrl(key: string) { return existsSync(join(BLOBS, key)) ? `/blobs/${key}` : null; },
    async put(key: string, data: Uint8Array, opts?: { contentType?: string }) {
      const path = join(BLOBS, key);
      mkdirSync(join(path, ".."), { recursive: true });
      await Bun.write(path, data);
      await Bun.write(`${path}.meta`, JSON.stringify({ contentType: opts?.contentType ?? "application/octet-stream" }));
    },
    async delete(key: string) {
      for (const p of [join(BLOBS, key), join(BLOBS, `${key}.meta`)]) {
        if (existsSync(p)) await Bun.write(p, "");
      }
    },
  },
  invalidateQueries() {},
  inference: {
    async complete(_prompt: string, _opts: { schema: { parse: (x: unknown) => unknown } }) {
      throw new Error("No inference service configured locally");
    },
  },
} as any;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/actions" && req.method === "POST") {
      try {
        const body = await req.json();
        const action = (Actions as any)[body.action];
        if (!action) return Response.json({ error: `Unknown action: ${body.action}` }, { status: 404 });
        const args = action.request ? action.request.parse(body.args ?? {}) : (body.args ?? {});
        const result = await action.handler(ctx, args);
        return Response.json(result ?? null);
      } catch (e: any) {
        return Response.json({ error: e?.message ?? String(e) }, { status: 400 });
      }
    }

    if (url.pathname === "/chatbot/api/chat" && req.method === "POST") {
      try {
        const body = await req.text();
        const forwarded: Record<string, string> = { "content-type": "application/json" };
        for (const name of ["x-llm-api-key", "x-llm-base-url", "x-llm-model"]) {
          const value = req.headers.get(name);
          if (value) forwarded[name] = value;
        }
        const res = await fetch("http://127.0.0.1:8000/api/chat", { method: "POST", headers: forwarded, body });
        const text = await res.text();
        return new Response(text, { status: res.status, headers: { "content-type": "application/json; charset=utf-8" } });
      } catch (e: any) {
        return Response.json({ error: `Chatbot backend unavailable: ${e?.message ?? e}` }, { status: 503 });
      }
    }

    if (url.pathname.startsWith("/blobs/")) {
      const key = decodeURIComponent(url.pathname.slice("/blobs/".length));
      const path = join(BLOBS, key);
      if (!existsSync(path)) return new Response("Not found", { status: 404 });
      let contentType = "application/octet-stream";
      const meta = `${path}.meta`;
      if (existsSync(meta)) contentType = JSON.parse(await Bun.file(meta).text()).contentType;
      return new Response(Bun.file(path), { headers: { "content-type": contentType } });
    }

    let pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    let filePath = join(ROOT, "client", "dist", pathname);
    if (!existsSync(filePath)) {
      filePath = join(ROOT, "client", "dist", "index.html");
      if (!existsSync(filePath)) return new Response("Run `bun run build` first", { status: 404 });
    }
    const ext = extname(filePath);
    return new Response(Bun.file(filePath), { headers: { "content-type": MIME[ext] ?? "application/octet-stream" } });
  },
});

console.log(`FixMe local site: http://localhost:${server.port}`);
