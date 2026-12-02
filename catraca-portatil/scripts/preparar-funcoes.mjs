import { mkdir, copyFile } from "node:fs/promises";

const destino = new URL("../functions/compartilhado/", import.meta.url);
await mkdir(destino, { recursive: true });
for (const arquivo of ["conflitos.js", "tempo.js"]) {
  await copyFile(new URL(`../public/js/${arquivo}`, import.meta.url), new URL(arquivo, destino));
}
