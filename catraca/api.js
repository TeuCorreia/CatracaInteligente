import { randomBytes, timingSafeEqual } from "node:crypto";
import { FotoInvalida } from "./rosto.js";

const sessaoMs = 120_000;
const tamanhoQuadro = 120 * 90 * 2;
const maxFoto = 160 * 1024;
const token128 = /^[a-f0-9]{32}$/;
const token256 = /^[a-f0-9]{64}$/;
const idAleatorio = () => randomBytes(16).toString("hex");

const json = (dados, status = 200) => Response.json(dados, { status });
const erro = (status, mensagem) => json({ mensagem }, status);
const texto = (corpo) => new Response(corpo, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
const semConteudo = () => new Response(null, { status: 204 });
const expirou = () => erro(410, "O QR Code expirou. Gere outro na catraca.");
const outroNavegador = () => erro(409, "Este QR Code já está em uso.");
const tentando = () => json({ estado: "tentando" });
const estado = (sessao) => sessao.resultado ?? { estado: "esperando", expira: sessao.expira };

class CorpoGrande extends Error {}
async function lerCorpo(req, limite) {
  if (!req.body) return Buffer.alloc(0);
  if (Number(req.headers.get("content-length")) > limite) throw new CorpoGrande();
  const partes = [];
  let total = 0;
  for await (const parte of req.body) {
    total += parte.byteLength;
    if (total > limite) throw new CorpoGrande();
    partes.push(parte);
  }
  return Buffer.concat(partes, total);
}

export function criarApi({ segredo, sessoes, reconhecer, decidir, gravarLog, agora = Date.now }) {
  async function dispositivo(req, rota, token) {
    if (!token256.test(segredo ?? "")) return erro(503, "Dispositivo indisponível.");
    if (!token256.test(token) || !timingSafeEqual(Buffer.from(token), Buffer.from(segredo))) {
      return erro(401, "Dispositivo inválido.");
    }
    if (rota === "sessao") {
      const sessao = { id: idAleatorio(), expira: agora() + sessaoMs, seq: 0, tentativas: 0 };
      await sessoes.criar(sessao);
      return texto(sessao.id);
    }
    if (rota !== "estado") return erro(404, "Rota inválida.");
    const dados = /^([a-f0-9]{32}):(\d{1,9})$/.exec((await lerCorpo(req, 43)).toString("latin1"));
    if (!dados) return erro(400, "Sessão inválida.");
    const sessao = await sessoes.ler();
    if (sessao?.id !== dados[1]) return texto("E");
    if (sessao.resultado?.sala) {
      const { numero, modulo, andar } = sessao.resultado.sala;
      return texto(`A\n${numero}\n${modulo}\n${andar}`);
    }
    if (sessao.resultado) return texto("N");
    if (sessao.transmitindo && sessao.ultimoQuadro + 2000 > agora() && Number(dados[2]) < sessao.seq) {
      const quadro = await sessoes.lerQuadro(sessao);
      if (quadro) return new Response(quadro, {
        headers: { "Content-Type": "application/octet-stream", "Content-Length": String(quadro.length) },
      });
    }
    return texto(sessao.celular ? "P" : "W");
  }

  async function verificar(req, id, navegador, rodada) {
    const tipo = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (tipo !== "image/jpeg") return erro(400, "Envie uma captura JPEG de até 160 KiB.");
    const foto = await lerCorpo(req, maxFoto);
    if (!foto.length) return erro(400, "Envie uma captura JPEG de até 160 KiB.");

    const operacao = idAleatorio();
    const reservado = await sessoes.alterar(id, (sessao) => {
      if (sessao.celular !== navegador) return { valor: outroNavegador() };
      if (sessao.resultado || !sessao.transmitindo || sessao.rodada !== rodada) {
        return { valor: json(estado(sessao)) };
      }
      const inicio = agora();
      if (sessao.leaseAte > inicio || inicio - (sessao.ultimaTentativa ?? 0) < 1400) {
        return { valor: tentando() };
      }
      sessao.operacao = operacao;
      sessao.leaseAte = inicio + 30_000;
      sessao.ultimaTentativa = inicio;
      return { valor: true, salvar: true };
    });
    if (reservado !== true) return reservado ?? expirou();

    function concluir(sessao, aplicar) {
      if (sessao.operacao !== operacao || sessao.leaseAte <= agora() ||
          !sessao.transmitindo || sessao.rodada !== rodada) return { valor: json(estado(sessao)) };
      return aplicar(sessao);
    }

    try {
      const leitura = await reconhecer(foto);
      if (leitura.orientar) {
        return await sessoes.alterar(id, (sessao) => concluir(sessao, () => ({
          valor: json({ estado: "tentando", mensagem: leitura.orientar }),
        }))) ?? expirou();
      }

      const decisao = await decidir(leitura.descritor);
      const resultado = await sessoes.alterar(id, (sessao) => concluir(sessao, () => {
        if (decisao.desconhecido && ++sessao.tentativas < 3) {
          return { valor: json({ estado: "tentando", mensagem: "Rosto ainda não reconhecido. Olhe para a câmera." }),
            salvar: true };
        }
        return { valor: true };
      }));
      if (resultado !== true) return resultado ?? expirou();

      const { sala, motivo, alunoId = null, turmaId = null } = decisao;
      await gravarLog(id, { alunoId, turmaId, status: sala ? "liberado" : "negado", origem: "esp32", timestamp: agora() });
      return await sessoes.alterar(id, (sessao) => concluir(sessao, () => {
        sessao.resultado = sala ? { estado: "liberado", sala } : { estado: "negado", mensagem: motivo };
        return { valor: json(sessao.resultado), salvar: true, previa: null };
      })) ?? expirou();
    } finally {
      await sessoes.alterar(id, (sessao) => {
        if (sessao.operacao !== operacao) return { valor: false };
        delete sessao.operacao;
        delete sessao.leaseAte;
        return { valor: true, salvar: true };
      }).catch(() => console.warn("O bloqueio da verificação vai expirar automaticamente."));
    }
  }

  async function celular(req, rota, token) {
    const [id, navegador, extra] = token.split(".");
    if (extra !== undefined || !token128.test(id ?? "") || !token128.test(navegador ?? "")) return expirou();
    const sessao = await sessoes.ler();
    if (sessao?.id !== id) return expirou();
    if (sessao.celular && sessao.celular !== navegador) return outroNavegador();
    if (rota === "estado") return json(estado(sessao));
    if (rota !== "iniciar" && sessao.celular !== navegador) return erro(403, "Inicie a verificação pelo celular.");
    if (rota === "verificar") return verificar(req, id, navegador, sessao.rodada);
    if (!["iniciar", "pausar", "quadro"].includes(rota)) return erro(404, "Rota inválida.");
    const pixels = rota === "quadro" && await lerCorpo(req, tamanhoQuadro);
    if (pixels && pixels.length !== tamanhoQuadro) return erro(400, "Quadro inválido.");

    return await sessoes.alterar(id, (atual) => {
      if (atual.celular && atual.celular !== navegador) return { valor: outroNavegador() };
      if (rota === "iniciar") {
        if (atual.celular === navegador && (atual.transmitindo || atual.resultado)) {
          return { valor: json(estado(atual)) };
        }
        atual.celular = navegador;
        atual.transmitindo = !atual.resultado;
        return { valor: json(estado(atual)), salvar: true };
      }
      if (rota === "pausar") {
        atual.transmitindo = false;
        atual.rodada = (atual.rodada ?? 0) + 1;
        return { valor: semConteudo(), salvar: true, previa: null };
      }
      if (atual.resultado || !atual.transmitindo || atual.rodada !== sessao.rodada ||
          agora() - (atual.ultimoQuadro ?? 0) < 250) {
        return { valor: semConteudo() };
      }
      const previa = Buffer.alloc(5 + tamanhoQuadro);
      previa[0] = 70;
      previa.writeUInt32LE(++atual.seq, 1);
      pixels.copy(previa, 5);
      atual.ultimoQuadro = agora();
      return { valor: semConteudo(), salvar: true, previa };
    }) ?? expirou();
  }

  return async (req, grupo, rota) => {
    let resposta;
    try {
      const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
      if (req.method !== "POST") resposta = erro(405, "Método inválido.");
      else if (grupo === "dispositivo") resposta = await dispositivo(req, rota, token);
      else if (grupo === "celular") resposta = await celular(req, rota, token);
      else resposta = erro(404, "Rota inválida.");
    } catch (falha) {
      if (falha instanceof CorpoGrande) resposta = erro(413, "Dados acima do limite.");
      else if (falha instanceof FotoInvalida) resposta = erro(400, falha.message);
      else {
        console.error("Falha na API da catraca:", falha.code ?? falha.name);
        resposta = erro(503, "Verificação temporariamente indisponível. Tente novamente.");
      }
    }
    resposta.headers.set("Cache-Control", "no-store, private");
    resposta.headers.set("X-Content-Type-Options", "nosniff");
    return resposta;
  };
}

