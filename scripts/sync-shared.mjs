import { cpSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const apps = [
  "apps/dentra-navigator",
  "apps/aiya-dental-clinic",
  "apps/peer-b-readonly-clinic",
];

for (const app of apps) {
  const target = resolve(root, app, "shared");
  mkdirSync(target, { recursive: true });
  cpSync(resolve(root, "packages/shared-schemas"), resolve(target, "shared-schemas"), {
    recursive: true,
    force: true,
  });
  cpSync(resolve(root, "packages/clinical-rules"), resolve(target, "clinical-rules"), {
    recursive: true,
    force: true,
  });
}

console.log(`Synced shared packages to ${apps.length} agent sites.`);
