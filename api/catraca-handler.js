import { cert, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { criarApi } from "../catraca/api.js";
import { criarSessoes } from "../catraca/sessoes.js";
import { criarSessoesFirebase } from "../catraca/sessoes-firebase.js";
import { decidirAcesso } from "../catraca/dados.js";
import { lerRosto } from "../catraca/rosto.js";

let atender;

class ConfiguracaoInvalida extends Error {}

function configurar() {
  const {
    FIREBASE_ADMIN_JSON, FIREBASE_DATABASE_URL, CATRACA_CHAVE_DISPOSITIVO,
    UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, VERCEL_ENV, VERCEL_URL,
  } = process.env;

  if (!CATRACA_CHAVE_DISPOSITIVO) throw new ConfiguracaoInvalida("CATRACA_CHAVE_DISPOSITIVO ausente.");
  if (!/^[a-f0-9]{64}$/.test(CATRACA_CHAVE_DISPOSITIVO)) {
    throw new ConfiguracaoInvalida("CATRACA_CHAVE_DISPOSITIVO deve ter 64 caracteres hexadecimais.");
  }
  if (!FIREBASE_DATABASE_URL) throw new ConfiguracaoInvalida("FIREBASE_DATABASE_URL ausente.");

  let banco;
  try {
    banco = new URL(FIREBASE_DATABASE_URL);
  } catch {
    throw new ConfiguracaoInvalida("FIREBASE_DATABASE_URL inválida.");
  }
  if (!/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|([a-z0-9-]+\.)?firebasedatabase\.app)\/?$/.test(banco.href)) {
    throw new ConfiguracaoInvalida("FIREBASE_DATABASE_URL inválida.");
  }
  if (!FIREBASE_ADMIN_JSON) throw new ConfiguracaoInvalida("FIREBASE_ADMIN_JSON ausente.");

  let conta;
  try {
    conta = JSON.parse(FIREBASE_ADMIN_JSON);
  } catch {
    throw new ConfiguracaoInvalida("FIREBASE_ADMIN_JSON não é um JSON válido.");
  }

  let db;
  try {
    db = getDatabase(initializeApp({ credential: cert(conta), databaseURL: banco.origin }));
  } catch {
    throw new ConfiguracaoInvalida("FIREBASE_ADMIN_JSON inválido.");
  }

  const namespace = `${banco.hostname}:${VERCEL_ENV === "production" ? "producao" : VERCEL_URL ?? "local"}`;

  // Usa o Upstash quando configurado; sem ele (ou com URL inválida), a
  // sessão fica no próprio Firebase, que já é necessário para o resto.
  let sessoes;
  if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN) {
    try {
      sessoes = criarSessoes({
        url: UPSTASH_REDIS_REST_URL,
        token: UPSTASH_REDIS_REST_TOKEN,
        namespace,
      });
    } catch {
      sessoes = criarSessoesFirebase({ db, namespace });
    }
  } else {
    sessoes = criarSessoesFirebase({ db, namespace });
  }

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
      const motivo = erro instanceof ConfiguracaoInvalida
        ? erro.message
        : "Falha interna ao ler a configuração.";
      console.error("Falha ao iniciar a catraca:", erro.name, motivo);
      return Response.json({ mensagem: "Configuração da catraca indisponível.", motivo },
        { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
  },
};
