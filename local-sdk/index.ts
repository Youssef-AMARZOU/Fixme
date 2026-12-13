// Local stand-in for the Hatch space SDK (not shipped to GitHub).
export { z } from "zod";
import type { z } from "zod";

export interface Ctx {
  db<T>(tenant?: string): T;
  blobs: {
    getUrl(key: string): Promise<string | null>;
    put(key: string, data: Uint8Array, opts?: { contentType?: string }): Promise<void>;
    delete(key: string): Promise<void>;
  };
  invalidateQueries(): void;
  inference: { complete<T>(prompt: string, opts: { schema: z.ZodType<T> }): Promise<T> };
}

export interface ActionDef {
  description?: string;
  request?: z.ZodTypeAny;
  response?: z.ZodTypeAny;
  handler: (ctx: Ctx, args: any) => any;
}

export type ActionsModule = Record<string, ActionDef>;

export function defineAction<T extends ActionDef>(def: T): T { return def; }
