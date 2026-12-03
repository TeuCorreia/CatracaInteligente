import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { cert, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { criarApi } from "./catraca/api.js";
import { criarSessoesFirebase } from "./catraca/sessoes-firebase.js";

const credencial = "C:/Users/Davis/Downloads/catraca inteligente/CatracaInteligente-Portatil/CatracaInteligente-Portatil/.catraca-local/firebase-admin.json";
const databaseURL = "https://catraca-inteligente-b90fe-default-rtdb.firebaseio.com";
const conta = JSON.parse(await readFile(credencial, "utf8"));
const app = initializeApp({ credential: cert(conta), databaseURL });
const db = getDatabase(app);
const namespace = `teste-${Date.now()}`;
let agora = 10_000;

const chave = "a".repeat(64);
const browser = "b".repeat(32);
const sala = { numero: "204", modulo: "A", andar: "2" };
const logs = [];
const sessoes = criarSessoesFirebase({ db, namespace, agora: () => agora });
const api = () => criarApi({
  segredo: chave,
  sessoes,
  agora: () => agora,
  reconhecer: async () => ({ descritor: [1] }),
  decidir: async () => ({ sala, alunoId: "a", turmaId: "b" }),
  gravarLog: async (...log) => logs.push(log),
});
const solicitar = (fn, grupo, rota, token, body, tipo = "text/plain") => fn(new Request(
  `https://example.com/api/catraca/${grupo}/${rota}`,
  { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": tipo }, body },
), grupo, rota);

try {
  const esp = (rota, body, token = chave) => solicitar(api(), "dispositivo", rota, token, body);
  assert.equal((await esp("sessao", null, "x")).status, 401);
  const resposta = await esp("sessao");
  const id = await resposta.text();
  assert.match(id, /^[a-f0-9]{32}$/);
  const cel = (rota, body, tipo, token = browser) => solicitar(api(), "celular", rota, `${id}.${token}`, body, tipo);

  assert.equal(await (await esp("estado", `${id}:0`)).text(), "W");
  assert.equal((await cel("quadro", Buffer.alloc(21600))).status, 403);
  assert.equal((await cel("iniciar")).status, 200);
  assert.equal((await cel("iniciar", null, null, "c".repeat(32))).status, 409);
  assert.equal(await (await esp("estado", `${id}:0`)).text(), "P");

  const imagem = Buffer.alloc(21600, 2);
  assert.equal((await cel("quadro", imagem)).status, 204);
  const previa = Buffer.from(await (await esp("estado", `${id}:0`)).arrayBuffer());
  assert.equal(previa[0], 70);
  assert.equal(previa.readUInt32LE(1), 1);
  assert.deepEqual(previa.subarray(5), imagem);

  agora += 2100;
  assert.equal(await (await esp("estado", `${id}:0`)).text(), "P");

  const foto = () => cel("verificar", Buffer.from([1]), "image/jpeg");
  assert.deepEqual(await (await foto()).json(), { estado: "liberado", sala });
  assert.deepEqual(await (await foto()).json(), { estado: "liberado", sala });
  assert.equal(logs.length, 1);
  assert.equal(await (await esp("estado", `${id}:1`)).text(), "A\n204\nA\n2");

  agora += 120000;
  assert.equal(await (await esp("estado", `${id}:0`)).text(), "E");
  assert.equal((await foto()).status, 410);

  console.log("OK: sessões no Firebase passaram em todos os passos.");
} catch (erro) {
  console.error(erro);
  process.exitCode = 1;
} finally {
  await db.ref(`catraca_sessoes/${namespace}`).remove();
}
