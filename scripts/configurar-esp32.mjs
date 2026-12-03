import { randomBytes, X509Certificate } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { connect, getCACertificates } from "node:tls";

const host = "catracainteligente.vercel.app";
const pasta = new URL("../firmware/CatracaESP32/", import.meta.url);
const arquivo = new URL("ServidorLocal.h", pasta);

function cadeiaAceita() {
  return new Promise((resolve, reject) => {
    const conexao = connect({ host, servername: host, port: 443, rejectUnauthorized: true }, () => {
      const cadeia = conexao.getPeerCertificate(true);
      conexao.end();
      resolve(cadeia);
    });
    conexao.setTimeout(12_000, () => conexao.destroy(new Error("Tempo esgotado ao consultar o HTTPS.")));
    conexao.once("error", reject);
  });
}

function acharRaiz(cadeia) {
  const confiaveis = getCACertificates("default").map((pem) => new X509Certificate(pem));
  const visitados = new Set();
  let elo = cadeia;
  while (elo?.raw && !visitados.has(elo.fingerprint256)) {
    visitados.add(elo.fingerprint256);
    const certificado = new X509Certificate(elo.raw);
    const raiz = confiaveis.find((ca) => ca.fingerprint256 === certificado.fingerprint256 ||
      (certificado.checkIssued(ca) && certificado.verify(ca.publicKey)));
    if (raiz) return raiz.toString().trim();
    elo = elo.issuerCertificate;
  }
  throw new Error("A autoridade do domínio não foi encontrada na cadeia HTTPS verificada.");
}

try {
  const raiz = acharRaiz(await cadeiaAceita());
  const existente = await readFile(arquivo, "utf8").catch((erro) => {
    if (erro.code !== "ENOENT") throw erro;
    return "";
  });
  if (existente && !existente.includes(`ORIGEM_SITE[] = "https://${host}"`)) {
    throw new Error("Há uma configuração de outro servidor nesta pasta. Use o sketch que veio no pacote.");
  }
  const chave = /CHAVE_DISPOSITIVO\[\] = "([a-f0-9]{64})"/.exec(existente)?.[1] ?? randomBytes(32).toString("hex");
  await writeFile(arquivo, [
    "#pragma once",
    `constexpr char ORIGEM_SITE[] = "https://${host}";`,
    `constexpr char CHAVE_DISPOSITIVO[] = "${chave}";`,
    `constexpr char CERTIFICADO_SERVIDOR[] = R"PEM(${raiz}\n)PEM";`,
    "",
  ].join("\n"));
  console.log("ServidorLocal.h foi gerado. Copie o valor de CHAVE_DISPOSITIVO para CATRACA_CHAVE_DISPOSITIVO na Vercel.");
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
}

