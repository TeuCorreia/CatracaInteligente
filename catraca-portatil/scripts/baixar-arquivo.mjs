import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const [, , url, arquivo] = process.argv;
try {
  const resposta = await fetch(url, { signal: AbortSignal.timeout(240_000) });
  if (!resposta.ok) throw new Error(`O download retornou HTTP ${resposta.status}`);
  await pipeline(Readable.fromWeb(resposta.body), createWriteStream(arquivo));
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
}
