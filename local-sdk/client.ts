// Local stand-in for @hatch/space-sdk/client.
import { QueryClient } from "@tanstack/react-query";

export const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 0 } },
});

export type ApiRequest<A, K extends keyof A> = A[K] extends { request: infer R } ? R : never;
export type ApiResponse<A, K extends keyof A> = A[K] extends { response: infer R } ? R : never;

type Client<A> = {
  [K in keyof A]: A[K] extends { request: infer R; response: infer O }
    ? (args: R extends { _input?: infer I } ? I : R) => Promise<O extends { _output?: infer O2 } ? O2 : O>
    : (...args: any[]) => Promise<any>;
};

export function createActionClient<A>(): Client<A> {
  return new Proxy({} as Client<A>, {
    get(_target, prop: string | symbol) {
      if (typeof prop !== "string") return undefined;
      return async (args: unknown) => {
        const res = await fetch("./actions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: prop, args: args ?? {} }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload?.error ?? `Action ${prop} failed (${res.status})`);
        return payload;
      };
    },
  });
}

export function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve({ dataBase64: result.split(",")[1] ?? "", mimeType: file.type });
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}
