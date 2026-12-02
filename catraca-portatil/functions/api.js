import { randomBytes, timingSafeEqual } from "node:crypto";
import { FotoInvalida } from "./rosto.js";

const PREFIXO = "/api/catraca/";
const SESSAO_MS = 120_000;
const QUADRO_MS = 2000;
const TAM_QUADRO = 120 * 90 * 2;
const token128 = /^[a-f0-9]{32}$/;
const token256 = /^[a-f0-9]{64}$/;

const texto = (res, msg) => res.type("text/plain").send(msg);
const erro = (res, code, mensagem) => res.status(code).json({ mensagem });

export function criarApi({ segredo, reconhecer, decidir, gravarLog, agora = Date.now }) {
  let atual = null;
  let processando = false;

  function limparQuadro(sessao) {
    clearTimeout(sessao.timerQuadro);
    sessao.quadro = null;
  }

  function descartar(sessao) {
    clearTimeout(sessao.timer);
    limparQuadro(sessao);
    if (atual === sessao) atual = null;
  }

  const valida = (sessao) => sessao && sessao === atual && agora() < sessao.expira;

  async function dispositivo(req, res, rota, token) {
    const esperado = segredo();
    if (!token256.test(esperado ?? "")) return erro(res, 503, "Dispositivo indisponível.");
    if (!token256.test(token) || !timingSafeEqual(Buffer.from(token), Buffer.from(esperado))) {
      return erro(res, 401, "Dispositivo inválido.");
    }
    if (rota === "sessao") {
      if (atual) descartar(atual);
      const sessao = {
        id: randomBytes(16).toString("hex"), expira: agora() + SESSAO_MS, seq: 0, tentativas: 0,
      };
      sessao.timer = setTimeout(() => descartar(sessao), SESSAO_MS).unref();
      atual = sessao;
      return texto(res, sessao.id);
    }
    if (rota !== "estado") return erro(res, 404, "Rota inválida.");
    const dados = req.rawBody?.length <= 43 && /^([a-f0-9]{32}):(\d{1,9})$/.exec(req.rawBody.toString("ascii"));
    if (!dados) return erro(res, 400, "Sessão inválida.");
    const sessao = atual;
    if (!valida(sessao) || dados[1] !== sessao.id) return texto(res, "E");
    if (sessao.resultado?.sala) {
      const { numero, modulo, andar } = sessao.resultado.sala;
      return texto(res, `A\n${numero}\n${modulo}\n${andar}`);
    }
    if (sessao.resultado) return texto(res, "N");
    if (sessao.quadro && agora() - sessao.ultimoQuadro < QUADRO_MS && Number(dados[2]) < sessao.seq) {
      return res.type("application/octet-stream").send(sessao.quadro);
    }
    return texto(res, sessao.celular ? "P" : "W");
  }

  async function celular(req, res, rota, token) {
    const [id, navegador, extra] = token.split(".");
    const sessao = atual;
    if (extra !== undefined || !token128.test(id ?? "") || !token128.test(navegador ?? "") ||
        !valida(sessao) || sessao.id !== id) {
      return erro(res, 410, "O QR Code expirou. Gere outro na catraca.");
    }
    if (sessao.celular && sessao.celular !== navegador) return erro(res, 409, "Este QR Code já está em uso.");
    if (rota === "estado") return res.json(sessao.resultado ?? { estado: "esperando", expira: sessao.expira });
    if (rota === "iniciar") {
      sessao.celular = navegador;
      sessao.transmitindo = !sessao.resultado;
      return res.json(sessao.resultado ?? { estado: "esperando", expira: sessao.expira });
    }
    if (sessao.celular !== navegador) return erro(res, 403, "Inicie a verificação pelo celular.");
    if (rota === "pausar") {
      sessao.transmitindo = false;
      sessao.rodada = (sessao.rodada ?? 0) + 1;
      limparQuadro(sessao);
      return res.status(204).end();
    }
    if (rota === "quadro") {
      if (sessao.resultado || !sessao.transmitindo) return res.status(204).end();
      if (req.rawBody?.length !== TAM_QUADRO) return erro(res, 400, "Quadro inválido.");
      const recebido = agora();
      if (recebido - (sessao.ultimoQuadro ?? 0) < 250) return res.status(204).end();
      limparQuadro(sessao);
      const quadro = Buffer.allocUnsafe(5 + TAM_QUADRO);
      quadro[0] = 70; // F + sequência uint32 little-endian + pixels RGB565 little-endian.
      quadro.writeUInt32LE(++sessao.seq, 1);
      req.rawBody.copy(quadro, 5);
      sessao.quadro = quadro;
      sessao.ultimoQuadro = recebido;
      sessao.timerQuadro = setTimeout(() => limparQuadro(sessao), QUADRO_MS).unref();
      return res.status(204).end();
    }
    if (rota !== "verificar") return erro(res, 404, "Rota inválida.");
    if (sessao.resultado) return res.json(sessao.resultado);
    if (!sessao.transmitindo) return res.json({ estado: "esperando" });
    if (!req.is("image/jpeg") || !req.rawBody?.length || req.rawBody.length > 160 * 1024) {
      return erro(res, 400, "Envie uma captura JPEG de até 160 KiB.");
    }
    const recebido = agora();
    if (processando || recebido - (sessao.ultimaTentativa ?? 0) < 1400) {
      return res.json({ estado: "tentando" });
    }
    processando = true;
    sessao.ultimaTentativa = recebido;
    const rodada = sessao.rodada;
    try {
      const leitura = await reconhecer(req.rawBody);
      if (leitura.orientar) return res.json({ estado: "tentando", mensagem: leitura.orientar });
      if (!valida(sessao)) return erro(res, 410, "O QR Code expirou. Gere outro na catraca.");
      if (sessao.rodada !== rodada) return res.json({ estado: "esperando" });
      const decisao = await decidir(leitura.descritor);
      if (!valida(sessao)) return erro(res, 410, "O QR Code expirou. Gere outro na catraca.");
      if (sessao.rodada !== rodada) return res.json({ estado: "esperando" });
      if (decisao.desconhecido && ++sessao.tentativas < 3) {
        return res.json({ estado: "tentando", mensagem: "Rosto ainda não reconhecido. Olhe para a câmera." });
      }
      const { sala, motivo, alunoId = null, turmaId = null } = decisao;
      await gravarLog(sessao.id, { alunoId, turmaId, status: sala ? "liberado" : "negado", origem: "esp32", timestamp: agora() });
      if (!valida(sessao)) return erro(res, 410, "O QR Code expirou. Gere outro na catraca.");
      limparQuadro(sessao);
      sessao.resultado = sala ? { estado: "liberado", sala } : { estado: "negado", mensagem: motivo };
      return res.json(sessao.resultado);
    } catch (falha) {
      if (falha instanceof FotoInvalida) return erro(res, 400, falha.message);
      throw falha;
    } finally {
      processando = false;
    }
  }

  return async (req, res) => {
    res.set("Cache-Control", "no-store, private");
    res.set("X-Content-Type-Options", "nosniff");
    if (req.method !== "POST") return erro(res, 405, "Método inválido.");
    const [grupo, rota, extra] = req.path.startsWith(PREFIXO) ? req.path.slice(PREFIXO.length).split("/") : [];
    if (extra !== undefined || !rota) return erro(res, 404, "Rota inválida.");
    const token = /^Bearer (\S+)$/.exec(req.get("Authorization") ?? "")?.[1] ?? "";
    if (atual && !valida(atual)) descartar(atual);
    try {
      if (grupo === "dispositivo") return await dispositivo(req, res, rota, token);
      if (grupo === "celular") return await celular(req, res, rota, token);
      return erro(res, 404, "Rota inválida.");
    } catch (falha) {
      console.error("Erro na API da catraca:", falha.code ?? falha.name, falha.message);
      return erro(res, 503, "Verificação temporariamente indisponível. Tente novamente.");
    }
  };
}
