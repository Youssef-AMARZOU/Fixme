// Local stand-in for @hatch/space-sdk/build.
import tailwind from "bun-plugin-tailwind";

export async function buildClient(): Promise<void> {
  const result = await Bun.build({
    entrypoints: ["client/index.html"],
    outdir: "client/dist",
    target: "browser",
    minify: true,
    sourcemap: "none",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [tailwind],
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("Client build failed");
  }
  console.log(`Built ${result.outputs.length} client assets into client/dist`);
}
