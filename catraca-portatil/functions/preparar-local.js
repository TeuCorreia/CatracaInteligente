import { createPrivateKey, randomBytes, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIPv4, createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import forge from "node-forge";

const raiz = new URL("../.catraca-local/", import.meta.url);
const sketch = new URL("../firmware/CatracaESP32/", import.meta.url);
const caminho = (nome) => new URL(nome, raiz);
const existe = (nome) => existsSync(caminho(nome));
const ler = (nome) => readFileSync(caminho(nome), "utf8");
const salvar = (nome, conteudo) => writeFileSync(caminho(nome), conteudo);
const pki = forge.pki;

function certificado(chaves, nome, anos) {
  const cert = pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "01" + randomBytes(16).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setUTCFullYear(cert.validity.notAfter.getUTCFullYear() + anos);
  cert.setSubject([{ name: "commonName", value: nome }]);
  return cert;
}

function carregarAutoridade() {
  if (existe("Catraca-Raiz.pem") !== existe("ca.key")) {
    throw new Error("O certificado local está incompleto. Restaure Catraca-Raiz.pem e ca.key ou extraia o ZIP em outra pasta.");
  }
  if (existe("ca.key")) {
    const pem = ler("Catraca-Raiz.pem");
    const chave = ler("ca.key");
    const verificado = new X509Certificate(pem);
    if (!verificado.ca || !verificado.checkPrivateKey(createPrivateKey(chave)) ||
        Date.parse(verificado.validTo) <= Date.now()) {
      throw new Error("O certificado local não confere com a chave ou expirou.");
    }
    return { pem, cert: pki.certificateFromPem(pem), chave: pki.privateKeyFromPem(chave) };
  }

  const chaves = pki.rsa.generateKeyPair(2048);
  const cert = certificado(chaves, "Catraca Inteligente Local CA", 5);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", critical: true, cA: true, pathLenConstraint: 0 },
    { name: "keyUsage", critical: true, keyCertSign: true, cRLSign: true },
    { name: "subjectKeyIdentifier" },
  ]);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const pem = pki.certificateToPem(cert);
  salvar("ca.key", pki.privateKeyToPem(chaves.privateKey));
  salvar("Catraca-Raiz.pem", pem);
  return { pem, cert, chave: chaves.privateKey };
}

function prepararServidor(endereco, autoridade) {
  if (existe("servidor.pem") && existe("servidor.key")) {
    const cert = new X509Certificate(ler("servidor.pem"));
    if (cert.checkIP(endereco) && cert.verify(new X509Certificate(autoridade.pem).publicKey) &&
        cert.checkPrivateKey(createPrivateKey(ler("servidor.key"))) &&
        Date.parse(cert.validFrom) <= Date.now() && Date.parse(cert.validTo) > Date.now() + 24 * 60 * 60 * 1000) {
      return;
    }
  }

  const chaves = pki.rsa.generateKeyPair(2048);
  const cert = certificado(chaves, endereco, 1);
  cert.setIssuer(autoridade.cert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", critical: true, cA: false },
    { name: "keyUsage", critical: true, digitalSignature: true, keyEncipherment: true },
    { name: "extKeyUsage", serverAuth: true },
    { name: "subjectAltName", altNames: [{ type: 7, ip: endereco }, { type: 2, value: endereco }] },
  ]);
  cert.sign(autoridade.chave, forge.md.sha256.create());
  salvar("servidor.key", pki.privateKeyToPem(chaves.privateKey));
  salvar("servidor.pem", pki.certificateToPem(cert));
}

async function portaEmUso(endereco, porta) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: endereco, port: porta });
    const concluir = (emUso) => {
      socket.destroy();
      resolve(emUso);
    };
    socket.setTimeout(1000, () => concluir(false));
    socket.once("connect", () => concluir(true));
    socket.once("error", () => concluir(false));
  });
}

async function configurar() {
  const [, , endereco, portaTexto] = process.argv;
  const porta = Number(portaTexto);
  if (!isIPv4(endereco) || endereco === "0.0.0.0" ||
      !Number.isInteger(porta) || porta < 1024 || porta > 65535) {
    throw new Error("Informe um IPv4 local e uma porta entre 1024 e 65535.");
  }
  if (await portaEmUso(endereco, porta)) {
    throw new Error(`A porta ${porta} já está em uso neste endereço. Feche a outra janela da catraca ou use -Porta 8444.`);
  }
  mkdirSync(fileURLToPath(raiz), { recursive: true });
  const anterior = existe("config.json") ? JSON.parse(ler("config.json")) : {};
  const chave = /^[a-f0-9]{64}$/.test(anterior.chaveDispositivo ?? "")
    ? anterior.chaveDispositivo : randomBytes(32).toString("hex");
  const autoridade = carregarAutoridade();
  prepararServidor(endereco, autoridade);
  salvar("Catraca-Raiz.cer", new X509Certificate(autoridade.pem).raw);
  salvar("config.json", JSON.stringify({
    endereco, porta, chaveDispositivo: chave,
    databaseURL: anterior.databaseURL ?? "https://catraca-inteligente-b90fe-default-rtdb.firebaseio.com",
  }, null, 2) + "\n");
  writeFileSync(new URL("ServidorLocal.h", sketch), [
    "#pragma once",
    `constexpr char ORIGEM_SITE[] = "https://${endereco}:${porta}";`,
    `constexpr char CHAVE_DISPOSITIVO[] = "${chave}";`,
    `constexpr char CERTIFICADO_SERVIDOR[] = R"PEM(${autoridade.pem.replace(/\r/g, "").trim()}\n)PEM";`,
    "",
  ].join("\n"));
}

configurar().catch((erro) => {
  console.error(erro.message);
  process.exitCode = 1;
});
