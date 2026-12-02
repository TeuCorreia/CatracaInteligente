import { readFile, writeFile } from "node:fs/promises";

const [, , origem, destino] = process.argv;
if (!origem || !destino) {
  console.error("Uso: node scripts/migrar-biometria.mjs <exportacao.json> <patch.json>");
  process.exit(1);
}

const banco = JSON.parse((await readFile(origem, "utf8")).replace(/^\uFEFF/, "")) ?? {};
if (typeof banco !== "object" || Array.isArray(banco)) {
  throw new Error("Use uma exportação JSON da raiz do Realtime Database.");
}
const patch = { "configuracao/biometriaMigrada": true };
for (const raiz of ["alunos", "professores"]) {
  const raizFacial = `faciais_${raiz}`;
  for (const [id, registro] of Object.entries(banco[raiz] ?? {})) {
    if (!registro || !Object.hasOwn(registro, "faceDescriptor")) continue;
    const descritor = registro.faceDescriptor;
    if (banco[raizFacial]?.[id] == null && Array.isArray(descritor) &&
        descritor.length >= 128 && descritor.slice(0, 128).every(Number.isFinite)) {
      patch[`${raizFacial}/${id}`] = descritor.slice(0, 128);
    } else if (banco[raizFacial]?.[id] == null && descritor != null) {
      throw new Error(`Descritor inválido em ${raiz}/${id}. Revise o cadastro antes de continuar.`);
    }
    patch[`${raiz}/${id}/faceDescriptor`] = null;
  }
}
await writeFile(destino, JSON.stringify(patch, null, 2) + "\n", { flag: "wx" });
console.log("Patch de migração gerado localmente.");
