import assert from "node:assert/strict";
import { test } from "node:test";
import { criarApi } from "./catraca/api.js";
import { criarSessoes } from "./catraca/sessoes.js";

function ambiente() {
  const itens = new Map();
  let agora = 10_000;
  const ler = (chave) => {
    const item = itens.get(chave);
    return item?.expira > agora ? item.valor : null;
  };
  const gravar = (chave, valor, ttl) => itens.set(chave, { valor, expira: agora + Number(ttl) });
  const enviar = async (_url, req) => {
    const [cmd, arg, teclas, sessao, quadro, ...valores] = JSON.parse(req.body);
    if (cmd === "GET") return Response.json({ result: ler(arg) });
    assert.equal(cmd, "EVAL");
    assert.equal(teclas, 2);
    if (valores.length === 2) {
      gravar(sessao, ...valores);
      itens.delete(quadro);
      return Response.json({ result: 1 });
    }
    const [esperado, valor, ttl, acao, previa] = valores;
    if (ler(sessao) !== esperado) return Response.json({ result: 0 });
    gravar(sessao, valor, ttl);
    if (acao === "salvar") gravar(quadro, previa, 2000);
    if (acao === "limpar") itens.delete(quadro);
    return Response.json({ result: 1 });
  };
  return { passar: (ms) => { agora += ms; }, agora: () => agora, sessoes: () => criarSessoes({
    url: "https://example.com", token: "teste", namespace: "teste", enviar, agora: () => agora,
  }) };
}

const chave = "a".repeat(64);
const browser = "b".repeat(32);
const sala = { numero: "204", modulo: "A", andar: "2" };
const solicitar = (fn, grupo, rota, token, body, tipo = "text/plain") => fn(new Request(
  `https://example.com/api/catraca/${grupo}/${rota}`,
  { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": tipo }, body },
), grupo, rota);

test("QR, prévia e liberação funcionam em instâncias independentes", async () => {
  const env = ambiente();
  const logs = [];
  const fabricar = () => criarApi({ segredo: chave, sessoes: env.sessoes(), agora: env.agora,
    reconhecer: async () => ({ descritor: [1] }), decidir: async () => ({ sala, alunoId: "a", turmaId: "b" }),
    gravarLog: async (...log) => logs.push(log),
  });
  const esp = (rota, body, token = chave) => solicitar(fabricar(), "dispositivo", rota, token, body);
  const recusado = await esp("sessao", null, "x");
  assert.equal(recusado.status, 401);
  const id = await (await esp("sessao")).text();
  const cel = (rota, body, tipo, token = browser) => solicitar(fabricar(), "celular", rota, `${id}.${token}`, body, tipo);
  assert.match(id, /^[a-f0-9]{32}$/);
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
  env.passar(2100);
  assert.equal(await (await esp("estado", `${id}:0`)).text(), "P");
  const foto = () => cel("verificar", Buffer.from([1]), "image/jpeg");
  assert.deepEqual(await (await foto()).json(), { estado: "liberado", sala });
  assert.deepEqual(await (await foto()).json(), { estado: "liberado", sala });
  assert.equal(logs.length, 1);
  assert.equal(await (await esp("estado", `${id}:1`)).text(), "A\n204\nA\n2");
  env.passar(120000);
  assert.equal(await (await esp("estado", `${id}:0`)).text(), "E");
  assert.equal((await foto()).status, 410);
});

test("requisições simultâneas não reconhecem duas vezes e pausar invalida reconhecimento pendente", async () => {
  const env = ambiente();
  let liberar, comecou;
  const inicio = new Promise((r) => { comecou = r; });
  const aguarda = new Promise((r) => { liberar = r; });
  const fabricar = () => criarApi({ segredo: chave, sessoes: env.sessoes(), agora: env.agora,
    reconhecer: async () => { comecou(); await aguarda; return { descritor: [1] }; },
    decidir: async () => ({ sala }), gravarLog: async () => assert.fail("Não deveria liberar"),
  });
  const id = await (await solicitar(fabricar(), "dispositivo", "sessao", chave)).text();
  const cel = (rota, body, tipo) => solicitar(fabricar(), "celular", rota, `${id}.${browser}`, body, tipo);
  await cel("iniciar");
  const pendente = cel("verificar", Buffer.from([1]), "image/jpeg");
  await inicio;
  assert.equal((await (await cel("verificar", Buffer.from([1]), "image/jpeg")).json()).estado, "tentando");
  await cel("pausar");
  await cel("iniciar");
  liberar();
  assert.equal((await (await pendente).json()).estado, "esperando");
  assert.equal(await (await solicitar(fabricar(), "dispositivo", "estado", chave, `${id}:0`)).text(), "P");
});

test("falha no Firebase impede a liberação e permite nova tentativa", async () => {
  const env = ambiente();
  let falhar = true;
  const fabricar = () => criarApi({ segredo: chave, sessoes: env.sessoes(), agora: env.agora,
    reconhecer: async () => ({ descritor: [1] }), decidir: async () => ({ sala }),
    gravarLog: async () => { if (falhar) throw new Error("Falha simulada"); },
  });
  const id = await (await solicitar(fabricar(), "dispositivo", "sessao", chave)).text();
  const cel = (rota, body, tipo) => solicitar(fabricar(), "celular", rota, `${id}.${browser}`, body, tipo);
  await cel("iniciar");
  assert.equal((await cel("verificar", Buffer.from([1]), "image/jpeg")).status, 503);
  assert.equal(await (await solicitar(fabricar(), "dispositivo", "estado", chave, `${id}:0`)).text(), "P");
  falhar = false;
  env.passar(1500);
  assert.equal((await (await cel("verificar", Buffer.from([1]), "image/jpeg")).json()).estado, "liberado");
});

