import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import jpeg from "jpeg-js";

const require = createRequire(import.meta.url);
let modelos;

function carregarModelos() {
  modelos ??= (async () => {
    const faceapi = require("@vladmandic/face-api/dist/face-api.node-wasm.js");
    const wasm = require("@tensorflow/tfjs-backend-wasm");
    wasm.setThreadsCount(1);
    await faceapi.tf.setBackend("wasm");
    await faceapi.tf.ready();
    const pasta = resolve(dirname(require.resolve("@vladmandic/face-api/package.json")), "model");
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromDisk(pasta),
      faceapi.nets.faceLandmark68Net.loadFromDisk(pasta),
      faceapi.nets.faceRecognitionNet.loadFromDisk(pasta),
    ]);
    return faceapi;
  })().catch((erro) => { modelos = undefined; throw erro; });
  return modelos;
}

export class FotoInvalida extends Error {}

export async function lerRosto(bytes) {
  let foto;
  try {
    foto = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: false, maxResolutionInMP: 0.4, maxMemoryUsageInMB: 32 });
    if (foto.width > 640 || foto.height > 640 || foto.width < 100 || foto.height < 100) throw new Error();
  } catch {
    throw new FotoInvalida("Imagem inválida. Tente novamente.");
  }
  const faceapi = await carregarModelos();
  const entrada = faceapi.tf.tensor3d(foto.data, [foto.height, foto.width, 3], "int32");
  try {
    const opcoes = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
    const deteccoes = await faceapi.detectAllFaces(entrada, opcoes);
    if (!deteccoes.length) return { orientar: "Centralize o rosto e melhore a iluminação." };
    if (deteccoes.length !== 1) return { orientar: "Aponte a câmera para uma pessoa por vez." };
    // O pipeline da biblioteca alinha o rosto pelos landmarks antes de obter o descritor.
    const resultado = await faceapi.detectSingleFace(entrada, opcoes).withFaceLandmarks().withFaceDescriptor();
    return resultado ? { descritor: resultado.descriptor } : { orientar: "Centralize o rosto." };
  } finally {
    entrada.dispose();
  }
}

export function acharAluno(descritor, cadastros) {
  let alunoId = null;
  let melhor = 0.5 ** 2;
  for (const [id, salvo] of Object.entries(cadastros ?? {})) {
    if (!Array.isArray(salvo) || salvo.length !== 128 || !salvo.every(Number.isFinite)) continue;
    let distancia = 0;
    for (let i = 0; i < 128; i++) distancia += (descritor[i] - salvo[i]) ** 2;
    if (distancia < melhor) {
      melhor = distancia;
      alunoId = id;
    }
  }
  return alunoId;
}
