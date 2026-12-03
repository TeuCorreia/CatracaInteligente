import { readFile } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { cert, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { decidirAcesso } from "./dados.js";
import { lerRosto } from "./rosto.js";
import { criarServidorHttps } from "./servidor-https.js";

const pastaLocal = new URL("../.catraca-local/", import.meta.url);
const lerArquivo = (nome, codificacao) => readFile(new URL(nome, pastaLocal), codificacao);

async function iniciar() {
  const { endereco, porta, chaveDispositivo, databaseURL } = JSON.parse(await lerArquivo("config.json", "utf8"));
  if (!isIPv4(endereco) || endereco === "0.0.0.0" || !Number.isInteger(porta) || porta < 1024 || porta > 65535 ||
      !/^[a-f0-9]{64}$/.test(chaveDispositivo ?? "")) {
    throw new Error("Configuração local inválida. Execute Configurar-CatracaLocal.ps1.");
  }
  const banco = new URL(databaseURL);
  if (banco.origin !== `https://${banco.hostname}` || banco.href !== `${banco.origin}/` ||
      !/^[a-z0-9-]+\.(firebaseio\.com|([a-z0-9-]+\.)?firebasedatabase\.app)$/.test(banco.hostname)) {
    throw new Error("Use a URL HTTPS do Firebase Realtime Database.");
  }

  const conta = JSON.parse((await lerArquivo("firebase-admin.json", "utf8")).replace(/^\uFEFF/, ""));
  const [key, certPem] = await Promise.all([lerArquivo("servidor.key"), lerArquivo("servidor.pem")]);
  const app = initializeApp({ credential: cert(conta), databaseURL: banco.origin });
  const db = getDatabase(app);
  const servidor = criarServidorHttps({ key, cert: certPem }, {
    segredo: () => chaveDispositivo,
    reconhecer: lerRosto,
    decidir: (descritor) => decidirAcesso(db, descritor),
    gravarLog: (id, dados) => db.ref(`logs_acesso/catraca_${id}`).set(dados),
  });

  servidor.once("error", (erro) => {
    if (erro.code === "EADDRNOTAVAIL") console.error("O IP configurado não está neste PC. Configure novamente com o IP do Wi-Fi.");
    else if (erro.code === "EADDRINUSE") console.error("A porta está ocupada. Feche o outro servidor ou configure outra porta.");
    else console.error("Falha no servidor HTTPS:", erro.message);
    process.exitCode = 1;
  });
  servidor.listen(porta, endereco, () => {
    console.log(`Painel e cadastro facial: https://${endereco}:${porta}/login.html`);
    console.log(`Leitor da catraca: https://${endereco}:${porta}/catraca.html`);
  });
}

iniciar().catch((erro) => {
  if (erro.code === "ENOENT" && erro.path?.endsWith("firebase-admin.json")) {
    console.error("Salve a credencial do Firebase em .catraca-local/firebase-admin.json.");
  } else if (erro.code === "ENOENT") {
    console.error("Faltam arquivos locais. Execute Configurar-CatracaLocal.ps1.");
  } else {
    console.error("Servidor indisponível:", erro.message);
  }
  process.exitCode = 1;
});
