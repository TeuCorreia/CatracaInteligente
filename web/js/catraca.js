const id = location.hash.slice(1);
const video = document.querySelector("#camera");
const estado = document.querySelector("#estado");
const iniciar = document.querySelector("#iniciar");
const parar = document.querySelector("#parar");
const orientacao = document.querySelector("#orientacao");
const tokenValido = /^[a-f0-9]{32}$/;
const preview = document.createElement("canvas");
preview.width = 120;
preview.height = 90;
const ctx = preview.getContext("2d", { willReadFrequently: true, alpha: false });
const foto = document.createElement("canvas");
const ctxFoto = foto.getContext("2d", { alpha: false });
const memoriaRgb = new Uint8Array(preview.width * preview.height * 2);
const sessaoLocal = `catraca:${id}`;
let navegador;
let execucao;
let terminou = false;

class FalhaApi extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

async function api(rota, { corpo, tipo, sinal, keepalive = false } = {}) {
  const headers = { Authorization: `Bearer ${id}.${navegador}` };
  if (tipo) headers["Content-Type"] = tipo;
  const controle = new AbortController();
  if (sinal?.aborted) controle.abort();
  const abortar = () => controle.abort();
  sinal?.addEventListener("abort", abortar, { once: true });
  const timeout = setTimeout(abortar, rota === "verificar" ? 24_000 : 9_000);
  try {
    const r = await fetch(`/api/catraca/celular/${rota}`, {
      method: "POST", headers, body: corpo, signal: controle.signal, cache: "no-store", keepalive,
    });
    if (r.status === 204) return null;
    const resposta = await r.json().catch(() => null);
    if (!r.ok) throw new FalhaApi(r.status, resposta?.mensagem ?? "Catraca indisponível. Tente novamente.");
    if (!resposta) throw new Error("Resposta da catraca indisponível. Tente novamente.");
    return resposta;
  } finally {
    clearTimeout(timeout);
    sinal?.removeEventListener("abort", abortar);
  }
}

function desligar() {
  execucao?.abort();
  execucao = undefined;
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  video.hidden = true;
  parar.hidden = true;
}

function finalizar(mensagem, classe) {
  terminou = true;
  desligar();
  iniciar.hidden = true;
  orientacao.hidden = true;
  estado.className = classe ?? "";
  estado.textContent = mensagem;
}

function aplicarResultado(r) {
  if (r.estado === "liberado") {
    const { numero, modulo, andar } = r.sala;
    const local = [`Sala ${numero}`, modulo && `módulo ${modulo}`, andar === "0" ? "térreo" : andar && `${andar}º andar`];
    finalizar(`Acesso liberado. ${local.filter(Boolean).join(" · ")}.`, "status-ok");
  } else if (r.estado === "negado") {
    finalizar(`Acesso negado. ${r.mensagem}`, "status-negado");
  }
}

function limitarErro(erro) {
  if ([403, 409, 410].includes(erro.status)) {
    finalizar(erro.message, "status-negado");
    return;
  }
  estado.textContent = erro.message;
}

function enviarPreview(sinal) {
  const { width: w, height: h } = preview;
  const vw = video.videoWidth, vh = video.videoHeight;
  const largura = Math.min(vw, vh * w / h);
  const altura = largura * h / w;
  ctx.setTransform(-1, 0, 0, 1, w, 0);
  ctx.drawImage(video, (vw - largura) / 2, (vh - altura) / 2, largura, altura, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  for (let p = 0, b = 0; p < data.length; p += 4, b += 2) {
    const rgb = ((data[p] & 0xf8) << 8) | ((data[p + 1] & 0xfc) << 3) | (data[p + 2] >> 3);
    memoriaRgb[b] = rgb & 255;
    memoriaRgb[b + 1] = rgb >> 8;
  }
  return api("quadro", { corpo: memoriaRgb, tipo: "application/octet-stream", sinal });
}

async function verificar(sinal) {
  const escala = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
  foto.width = Math.round(video.videoWidth * escala);
  foto.height = Math.round(video.videoHeight * escala);
  ctxFoto.drawImage(video, 0, 0, foto.width, foto.height);
  const imagem = await new Promise((resolve) => foto.toBlob(resolve, "image/jpeg", 0.76));
  if (sinal.aborted) return;
  if (!imagem?.size) throw new Error("Não foi possível capturar a imagem.");
  const r = await api("verificar", { corpo: imagem, tipo: "image/jpeg", sinal });
  if (sinal.aborted) return;
  if (r.mensagem && r.estado === "tentando") estado.textContent = r.mensagem;
  aplicarResultado(r);
}

function repetir(tarefa, espera, sinal) {
  const executar = async () => {
    if (sinal.aborted) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) await tarefa(sinal);
    } catch (erro) {
      if (!sinal.aborted) {
        if ([403, 409, 410].includes(erro.status)) limitarErro(erro);
        else if (tarefa === verificar) {
          if (erro.name === "AbortError") {
            estado.textContent = "A verificação demorou para responder. Tentando novamente.";
          } else if (erro instanceof TypeError) {
            estado.textContent = "Falha na comunicação com a catraca. Tentando novamente.";
          } else {
            limitarErro(erro);
          }
        }
      }
    }
    if (!sinal.aborted) setTimeout(executar, espera);
  };
  setTimeout(executar, espera);
}

async function pausar() {
  if (!execucao) return;
  desligar();
  if (terminou) return;
  iniciar.hidden = false;
  estado.textContent = "Câmera desligada. Toque no botão para retomar.";
  try { await api("pausar", { keepalive: true }); }
  catch (erro) { if ([409, 410].includes(erro.status)) limitarErro(erro); }
  if (!terminou) iniciar.disabled = false;
}

iniciar.addEventListener("click", async () => {
  iniciar.disabled = true;
  const controle = new AbortController();
  execucao = controle;
  try {
    estado.textContent = "Aguardando permissão para a câmera…";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
    if (controle.signal.aborted) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    video.srcObject = stream;
    stream.getVideoTracks()[0]?.addEventListener("ended", pausar, { once: true });
    const r = await api("iniciar", { sinal: controle.signal });
    if (controle.signal.aborted) return;
    aplicarResultado(r);
    if (terminou) return;
    video.hidden = false;
    await video.play();
    if (controle.signal.aborted) return;
    iniciar.hidden = true;
    parar.hidden = false;
    estado.textContent = "Olhe para a câmera e aguarde.";
    const expirar = setTimeout(() => finalizar("O QR Code expirou. Gere outro na catraca.", "status-negado"),
      Math.min(120_000, Math.max(2000, r.expira - Date.now() + 3000)));
    controle.signal.addEventListener("abort", () => clearTimeout(expirar), { once: true });
    repetir(enviarPreview, 320, controle.signal);
    repetir(verificar, 1800, controle.signal);
  } catch (erro) {
    if (controle.signal.aborted) return;
    desligar();
    if (["NotAllowedError", "NotFoundError", "NotReadableError"].includes(erro.name)) {
      estado.textContent = "Câmera indisponível. Confira a permissão e tente novamente.";
    } else {
      limitarErro(erro);
    }
    if (!terminou) iniciar.disabled = false;
  }
});

parar.addEventListener("click", pausar);
window.addEventListener("pagehide", () => { if (execucao) pausar(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && execucao) pausar();
});

async function preparar() {
  if (!tokenValido.test(id)) return finalizar("Escaneie o QR Code exibido na catraca.");
  if (!navigator.mediaDevices?.getUserMedia) return finalizar("Abra o link HTTPS em um navegador com acesso à câmera.");
  try {
    const salvo = sessionStorage.getItem(sessaoLocal);
    navegador = tokenValido.test(salvo ?? "") ? salvo : Array.from(
      crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    sessionStorage.setItem(sessaoLocal, navegador);
    aplicarResultado(await api("estado"));
    if (!terminou) {
      estado.textContent = "Posicione o rosto à frente do celular.";
      iniciar.disabled = false;
    }
  } catch (erro) {
    limitarErro(erro);
    if (!terminou) estado.textContent = "Catraca indisponível. Recarregue a página ou gere outro QR Code.";
  }
}

preparar();
