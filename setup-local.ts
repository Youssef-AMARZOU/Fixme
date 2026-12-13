// One-command local setup: patch package.json to use the local Hatch SDK shim,
// add the Tailwind plugin, install deps and build the client.
// Reverts cleanly with `git checkout -- package.json bun.lock`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";

const root = join(import.meta.dir);
const pkgPath = join(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));

pkg.dependencies["@hatch/space-sdk"] = "file:./local-sdk";
pkg.devDependencies = pkg.devDependencies ?? {};
pkg.devDependencies["bun-plugin-tailwind"] = "0.1.2";
pkg.scripts = pkg.scripts ?? {};
pkg.scripts["setup:local"] = "bun setup-local.ts";
pkg.scripts["dev:local"] = "bun local-dev-server.ts";

writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
console.log("package.json patched (local shim)");

await $`bun install`;
await $`bun run build:client`;
console.log("Setup complete. Run: bun run dev:local");
