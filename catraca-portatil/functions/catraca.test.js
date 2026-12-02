import assert from "node:assert/strict";
import { test } from "node:test";
import jpeg from "jpeg-js";
import { criarApi } from "./api.js";
import { decidirAcesso } from "./dados.js";
import { lerRosto } from "./rosto.js";

const dispositivo = "a".repeat(64);
const navegador = "b".repeat(32);

function chamadasApi({ reconhecer, decidir, gravarLog, agora }) {
  const handle = criarApi({ segredo: () => dispositivo, reconhecer, decidir, gravarLog, agora });
  return async (path, token, rawBody, tipo) => {
    const r = { codigo: 200 };
    const res = {
      set: () => res, type: () => res,
      status: (codigo) => { r.codigo = codigo; return res; },
      send: (corpo) => { r.corpo = corpo; },
      json: (corpo) => { r.corpo = corpo; },
      end: () => {},
    };
    await handle({
      method: "POST", path: `/api/catraca/${path}`,
      rawBody: rawBody === undefined ? undefined : Buffer.from(rawBody),
      get: () => `Bearer ${token}`, is: (esperado) => tipo === esperado,
    }, res);
    return r;
  };
}

test("sessão do sensor, prévia RGB565 e aprovação única gravada no log", async () => {
  const sala = { numero: "204", modulo: "A", andar: "2" };
  const logs = [];
  let agora = Date.now();
  const pedir = chamadasApi({
    reconhecer: async () => ({ descritor: [1] }),
    decidir: async () => ({ alunoId: "aluno", turmaId: "aula", sala }),
    gravarLog: async (...log) => { logs.push(log); },
    agora: () => agora,
  });
  assert.equal((await pedir("dispositivo/sessao", "errado")).codigo, 401);
  const { corpo: id } = await pedir("dispositivo/sessao", dispositivo);
  const celular = `${id}.${navegador}`;
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.equal((await pedir("dispositivo/estado", dispositivo, `${id}:0`)).corpo, "W");
  assert.equal((await pedir("celular/estado", celular)).corpo.estado, "esperando");
  const quadro = Buffer.alloc(120 * 90 * 2, 2);
  assert.equal((await pedir("celular/quadro", celular, quadro)).codigo, 403);
  assert.equal((await pedir("celular/iniciar", celular)).codigo, 200);
  assert.equal((await pedir("celular/iniciar", `${id}.${"c".repeat(32)}`)).codigo, 409);
  assert.equal((await pedir("dispositivo/estado", dispositivo, `${id}:0`)).corpo, "P");
  assert.equal((await pedir("celular/quadro", celular, quadro)).codigo, 204);
  const { corpo: imagem } = await pedir("dispositivo/estado", dispositivo, `${id}:0`);
  assert.equal(imagem[0], 70);
  assert.equal(imagem.readUInt32LE(1), 1);
  assert.deepEqual(imagem.subarray(5), quadro);
  assert.equal((await pedir("dispositivo/estado", dispositivo, `${id}:1`)).corpo, "P");
  agora += 2200;
  assert.equal((await pedir("dispositivo/estado", dispositivo, `${id}:0`)).corpo, "P");
  assert.equal((await pedir("dispositivo/estado", celular, `${id}:0`)).codigo, 401);
  assert.equal((await pedir("celular/verificar", celular, "matricula:2024001", "text/plain")).codigo, 400);
  const verificar = () => pedir("celular/verificar", celular, [1], "image/jpeg");
  assert.deepEqual((await verificar()).corpo, { estado: "liberado", sala });
  assert.deepEqual((await verificar()).corpo, { estado: "liberado", sala });
  assert.equal((await pedir("dispositivo/estado", dispositivo, `${id}:1`)).corpo, "A\n204\nA\n2");
  assert.deepEqual(logs, [[id, { alunoId: "aluno", turmaId: "aula", status: "liberado", origem: "esp32", timestamp: agora }]]);
  agora += 120_000;
  assert.equal((await pedir("dispositivo/estado", dispositivo, `${id}:1`)).corpo, "E");
  assert.equal((await verificar()).codigo, 410);
});

test("falha ao gravar aprovação mantém o ESP32 aguardando", async () => {
  let agora = Date.now();
  let falhar = true;
  const pedir = chamadasApi({
    reconhecer: async () => ({ descritor: [1] }),
    decidir: async () => ({ sala: { numero: "101", modulo: "", andar: "1" } }),
    gravarLog: async () => { if (falhar) throw new Error("Firebase de teste indisponível"); },
    agora: () => agora,
  });
  const { corpo: id } = await pedir("dispositivo/sessao", dispositivo);
  const celular = `${id}.${navegador}`;
  await pedir("celular/iniciar", celular);
  const consultar = () => pedir("dispositivo/estado", dispositivo, `${id}:0`);
  const verificar = () => pedir("celular/verificar", celular, [1], "image/jpeg");
  assert.equal((await verificar()).codigo, 503);
  assert.equal((await consultar()).corpo, "P");
  falhar = false;
  agora += 1500;
  assert.equal((await verificar()).corpo.estado, "liberado");
  assert.equal((await consultar()).corpo, "A\n101\n\n1");
});

test("busca a sala no fuso de São Paulo e exige aluno ativo e janela de aula", async () => {
  const d = Array(128).fill(0.2);
  const caminhos = {
    "configuracao/biometriaMigrada": true, faciais_alunos: { aluno: d },
    "alunos/aluno": { ativo: true }, "alunos_disciplinas/aluno": { turma: true },
    "disciplinas/turma": { nome: "Eletrônica", alunoIds: ["aluno"] },
    turmas: { aula: { data: "2026-11-27", horario: "22:50", horarioFim: "23:59", curso: "Eletrônica", salaId: "sala1" } },
    "salas/sala1": { numero: 103, modulo: "A", andar: 1 },
  };
  const db = { ref: (path) => ({
    get: async () => ({ val: () => caminhos[path] }),
    orderByChild: (campo) => ({
      equalTo: (data) => ({ get: async () => ({
        val: () => Object.fromEntries(Object.entries(caminhos[path]).filter(([, aula]) => aula[campo] === data)),
      }) }),
    }),
  }) };
  const decidir = (utc) => decidirAcesso(db, d, new Date(utc));
  assert.equal((await decidir("2026-11-28T01:19:00Z")).sala, undefined);
  assert.deepEqual((await decidir("2026-11-28T01:20:00Z")).sala, { numero: "103", modulo: "A", andar: "1" });
  assert.equal((await decidir("2026-11-28T02:59:00Z")).sala, undefined);
  caminhos["alunos/aluno"].ativo = false;
  assert.equal((await decidir("2026-11-28T01:20:00Z")).motivo, "Cadastro inativo.");
});

test("carrega os modelos reais no Node e pede um rosto em uma captura vazia", async () => {
  const w = 160, h = 120;
  const data = Buffer.alloc(w * h * 4, 127);
  const foto = jpeg.encode({ data, width: w, height: h }, 70).data;
  assert.match((await lerRosto(foto)).orientar, /rosto/);
  await assert.rejects(lerRosto(Buffer.from([1])), { message: "Imagem inválida. Tente novamente." });
});
