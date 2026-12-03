import { cert, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { criarApi } from "../catraca/api.js";
import { criarSessoes } from "../catraca/sessoes.js";
import { decidirAcesso } from "../catraca/dados.js";
import { lerRosto } from "../catraca/rosto.js";

let atender;

function configurar() {
  const {
    FIREBASE_ADMIN_JSON, FIREBASE_DATABASE_URL, CATRACA_CHAVE_DISPOSITIVO,
    UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, VERCEL_ENV, VERCEL_URL,
  } = process.env;
  if (!/^[a-f0-9]{64}$/.test(CATRACA_CHAVE_DISPOSITIVO ?? "")) {
    throw new Error("Chave do dispositivo ausente ou inválida.");
  }
  const banco = new URL(FIREBASE_DATABASE_URL);
  if (!/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|([a-z0-9-]+\.)?firebasedatabase\.app)\/?$/.test(banco.href)) {
    throw new Error("URL do Realtime Database inválida.");
  }
  const sessoes = criarSessoes({
    url: UPSTASH_REDIS_REST_URL,
    token: UPSTASH_REDIS_REST_TOKEN,
    namespace: `${banco.hostname}:${VERCEL_ENV === "production" ? "producao" : VERCEL_URL ?? "local"}`,
  });
  const conta = JSON.parse(FIREBASE_ADMIN_JSON);
  const db = getDatabase(initializeApp({ credential: cert(conta), databaseURL: banco.origin }));
  return criarApi({
    segredo: CATRACA_CHAVE_DISPOSITIVO,
    sessoes,
    reconhecer: lerRosto,
    decidir: (descritor) => decidirAcesso(db, descritor),
    gravarLog: (id, dados) => db.ref(`logs_acesso/catraca_${id}`).set(dados),
  });
}

export default {
  async fetch(req) {
    const { pathname, searchParams } = new URL(req.url);
    const rotaOriginal = /^\/api\/catraca\/(dispositivo|celular)\/([a-z]+)$/.exec(pathname);
    const grupo = rotaOriginal?.[1] ?? searchParams.get("grupo");
    const rota = rotaOriginal?.[2] ?? searchParams.get("acao");
    if (req.method !== "POST") {
      return Response.json({ mensagem: "Método inválido." }, { status: 405, headers: { Allow: "POST" } });
    }
    try {
      atender ??= configurar();
      return await atender(req, grupo, rota);
    } catch (erro) {
      console.error("Falha ao iniciar a catraca:", erro.name);
      return Response.json({ mensagem: "Configuração da catraca indisponível." },
        { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
  },
};

