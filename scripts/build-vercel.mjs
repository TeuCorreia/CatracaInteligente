import { cp, mkdir, readdir, access } from "node:fs/promises";

const raiz = new URL("../", import.meta.url);
const origem = (caminho) => new URL(caminho, raiz);
const destino = (caminho) => origem(`dist/${caminho}`);

await access(origem("index.html")).catch(() => {
  throw new Error("Copie a integração para a raiz do repositório CatracaInteligente, junto de index.html.");
});
await mkdir(destino(""), { recursive: true });
for (const entrada of await readdir(raiz, { withFileTypes: true })) {
  if (entrada.isFile() && entrada.name.endsWith(".html")) {
    await cp(origem(entrada.name), destino(entrada.name));
  }
}
for (const pasta of ["css", "js"]) {
  await cp(origem(`${pasta}/`), destino(`${pasta}/`), { recursive: true });
}
await cp(origem("web/"), destino(""), { recursive: true });

