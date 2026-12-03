// ============================================================
// PRÉDIO 3D — composição do campus (o terreno em volta do prédio)
//
// • Árvores em grupos naturais (aleatório com semente fixa: sempre igual entre recargas), mais densas
//   atrás e nas laterais, emoldurando o prédio. Nada alto no "corredor de visão" (frente-direita,
//   de onde a câmera olha): ali ficam jardins baixos, para as salas nunca ficarem escondidas.
// • Caminhos pelo gramado até as ruas laterais e a de trás, com postes e bancos.
// • Piso de pedra na praça, totem de entrada e jardins com flores e arbustos.
// ============================================================
import * as THREE from "three";
import { mat, geo, geoCaixa, OPC, sombraContato, pocaDeLuz, materialTexto, geoPlano } from "./recursos.js";
import { desenharModelo, ARVORES } from "./modelos.js";

const CHAO = -.6;
const m4 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Gerador aleatório com semente (mulberry32): mesma cena em toda recarga. */
function aleatorio(semente) {
  let a = semente >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Piso de pedra da praça: textura de placas com juntas (canvas, repetida). */
function materialPiso() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#dcdcd8"; ctx.fillRect(0, 0, 256, 256);
  const tons = ["#d6d6d1", "#e0e0dc", "#d2d3cf", "#dadad6"];
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    ctx.fillStyle = tons[(x * 3 + y * 5) % 4];
    ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function arvore(p, nome, x, z, tam, rot) {
  const pinheiro = nome.startsWith("pinheiro");
  sombraContato(p, x, CHAO + .005, z, (pinheiro ? 2.2 : 2.9) * tam);
  return desenharModelo(p, nome, { x, y: CHAO - .02, z, rot, altura: (pinheiro ? 4.7 : 3.8) * tam }, OPC.casco);
}

function banco(p, x, z, rot) {
  const s = Math.sin(rot), c = Math.cos(rot);
  const peca = (w, h, d, material, lx, y, lz) => p.forma(geoCaixa(1, 1, 1), material,
    new THREE.Matrix4().makeRotationY(rot).scale(new THREE.Vector3(w, h, d)).setPosition(x + lx * c + lz * s, y, z - lx * s + lz * c), OPC.casco);
  sombraContato(p, x, CHAO + .01, z, 2.2, 1.1, rot);
  peca(1.6, .06, .5, mat.madeira, 0, CHAO + .45, 0);
  peca(1.6, .42, .07, mat.madeira, 0, CHAO + .72, -.24);
  for (const lx of [-.65, .65]) peca(.06, .42, .45, mat.estrutura, lx, CHAO + .21, 0);
}

function poste(p, x, z) {
  pocaDeLuz(p, x, CHAO + .045, z, 2.8);
  const m = m4(x, CHAO, z);
  p.forma(geo.poste, mat.poste, m, OPC.casco); p.forma(geo.lampada, mat.luz, m, OPC.mobilia);
}

/** Jardim oval baixo: borda, terra, arbustos e flores (não bloqueia a vista). */
function jardim(p, x, z, raio, rnd) {
  p.forma(geo.canteiro, mat.laje, new THREE.Matrix4().makeScale(raio / 1.3, 1, raio / 1.6).setPosition(x, CHAO, z), OPC.casco);
  p.forma(geo.terraCanteiro, mat.terra, new THREE.Matrix4().makeScale(raio / 1.3, 1, raio / 1.6).setPosition(x, CHAO, z), OPC.mobilia);
  const FLORES = ["florVermelha", "florAmarela", "florRoxa", "capim", "arbustoPequeno"];
  for (let i = 0; i < 12 + Math.round(raio * 4); i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * raio * .78;
    const nome = FLORES[Math.floor(rnd() * FLORES.length)];
    desenharModelo(p, nome, { x: x + Math.cos(a) * r, y: CHAO + .28, z: z + Math.sin(a) * r * .8, rot: a, altura: nome === "arbustoPequeno" ? .55 : .4 + rnd() * .15 }, OPC.mobilia);
  }
}

/**
 * Compõe o campus. `livre(x, z)` diz se o ponto está fora de rua/estacionamento (vem de detalhes.js).
 * @returns {{ caminhos: {eixo:string, linha:number, de:number, ate:number}[] }} caminhos (para os pedestres)
 */
export function comporCampus(p, W, D, livre) {
  const frente = D / 2, zTras = -(frente + 24), xLado = W / 2 + 30;
  const rnd = aleatorio(20261129);

  // ---------- piso da praça ----------
  const piso = materialPiso();
  piso.repeat.set((W + 9) / 2.6, (D + 9) / 2.6);
  mat.pisoPraca = new THREE.MeshStandardMaterial({ map: piso, roughness: .9 });
  p.caixa(W + 9, .061, D + 9, mat.pisoPraca, 0, -.6, 0, OPC.mobilia);

  // ---------- caminhos pelo gramado (laterais e fundo) ----------
  const caminhos = [];
  const largura = 2.2;
  for (const s of [-1, 1]) {
    const de = W / 2 + 4.5, ate = xLado - 4.6, meio = s * (de + ate) / 2;
    p.caixa(ate - de, .07, largura, mat.caminho, meio, -.6, 0, OPC.mobilia);
    caminhos.push({ eixo: "x", linha: 0, de: s > 0 ? de : -ate, ate: s > 0 ? ate : -de });
    for (let x = de + 4; x < ate - 2; x += 8) { poste(p, s * x, 1.6); if ((x | 0) % 16 < 8) banco(p, s * x + s * 2, -1.7, 0); }
  }
  {
    const de = frente + 4.5, ate = -zTras - 4.6;   // atrás do prédio (z negativo)
    p.caixa(largura, .07, ate - de, mat.caminho, 0, -.6, -(de + ate) / 2, OPC.mobilia);
    caminhos.push({ eixo: "z", linha: 0, de: -ate, ate: -de });
    for (let z = de + 4; z < ate - 2; z += 8) poste(p, 1.6, -z);
  }
  const noCaminho = (x, z) => (Math.abs(z) < 2.6 && Math.abs(x) > W / 2 + 3) || (Math.abs(x) < 2.6 && z < -frente - 3);

  // ---------- corredor de visão (frente-direita): só jardins baixos ----------
  const corredor = (x, z) => x > -4 && z > -2 && Math.hypot(x, z) < 34;
  jardim(p, W / 2 + 7.5, frente + 2.5, 2.4, rnd);
  jardim(p, W / 2 + 12.5, 5.2, 2.0, rnd);
  jardim(p, W / 2 + 9, -frente + 1.5, 1.8, rnd);
  for (const [x, z, r] of [[W / 2 + 16, 4.5, 0], [W / 2 + 6, -3.2, Math.PI]]) banco(p, x, z, r);

  // ---------- árvores em grupos (amostragem com distância mínima) ----------
  const praca = (x, z) => Math.abs(x) < W / 2 + 5.5 && Math.abs(z) < frente + 5.5;
  const dentro = (x, z) => Math.abs(x) < xLado - 6.5 && z > zTras + 6.5 && z < frente + 9;
  const plantadas = [];
  // centros de grupo: mais atrás e à esquerda (emolduram o prédio sem tapar)
  const grupos = [[-W / 2 - 12, -6, 9], [-W / 2 - 10, 7, 6], [0, zTras + 12, 10], [W / 2 + 14, zTras + 11, 8],
                  [-xLado + 12, zTras + 10, 8], [W / 2 + 19, -14, 6], [-W / 2 - 20, -18, 7]];
  for (const [cx, cz, raio] of grupos) {
    for (let tent = 0; tent < raio * 4; tent++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * raio;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!dentro(x, z) || praca(x, z) || noCaminho(x, z) || corredor(x, z) || !livre(x, z)) continue;
      if (plantadas.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3.1)) continue;
      plantadas.push([x, z]);
      // espécies por região: pinheiros ao fundo, frondosas na frente e nas laterais
      const fundo = z < zTras + 16;
      const nome = fundo && rnd() < .6 ? ["pinheiro", "pinheiro2", "pinheiroAlto"][Math.floor(rnd() * 3)] : ARVORES[Math.floor(rnd() * ARVORES.length)];
      if (!arvore(p, nome, x, z, .8 + rnd() * .5, rnd() * 6.28)) {
        // plano B (sem modelos): copa redonda simples
        const m = new THREE.Matrix4().makeScale(1, 1, 1).setPosition(x, CHAO, z);
        p.forma(geo.troncoAlto, mat.tronco, m, OPC.casco); p.forma(geo.copaRedonda, mat.folhas[plantadas.length % 4], m, OPC.casco);
      }
    }
  }
  // arbustos soltos e flores pelo gramado (inclusive no corredor: são baixos)
  for (let i = 0; i < 90; i++) {
    const x = (rnd() * 2 - 1) * (xLado - 7), z = zTras + 7 + rnd() * (frente + 8.5 - zTras - 7);
    if (praca(x, z) || noCaminho(x, z) || !livre(x, z)) continue;
    const r = rnd();
    const nome = r < .35 ? "capim" : r < .55 ? "arbusto" : r < .7 ? "arbustoDetalhado" : r < .82 ? "florAmarela" : r < .92 ? "pedra" : "florVermelha";
    desenharModelo(p, nome, { x, y: CHAO - .02, z, rot: rnd() * 6.28, largura: nome.startsWith("arbusto") ? .9 + rnd() * .6 : undefined,
      altura: nome.startsWith("arbusto") ? undefined : nome === "pedra" ? .3 : .45 + rnd() * .2 }, OPC.mobilia);
  }

  // ---------- totem de entrada do campus (na calçada, ao lado do caminho principal) ----------
  const zTotem = frente + 24 - 5.2;
  p.caixa(.7, 2.6, .32, mat.estrutura, 3.1, CHAO + 1.3, zTotem, OPC.casco);
  p.forma(geoPlano(.6, 1.9), materialTexto("CAMPUS", { largura: 128, altura: 420, tamanho: 44 }),
    new THREE.Matrix4().makeRotationZ(0).setPosition(3.1, CHAO + 1.45, zTotem + .17), OPC.mobilia);
  p.caixa(.72, .12, .34, mat.faixa, 3.1, CHAO + 2.66, zTotem, OPC.casco);

  return { caminhos };
}
