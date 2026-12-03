// ============================================================
// PRÉDIO 3D — recursos compartilhados (materiais, geometrias, "lote")
//
// Por que existe: criar uma geometria/material por peça gera milhares de objetos
// e centenas de chamadas de desenho. Aqui:
//   • materiais e geometrias comuns são criados UMA vez e reutilizados;
//   • o Lote funde todas as caixas estáticas de mesmo material numa só malha.
// ============================================================
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STATUS, SELECAO } from "./config.js";

export const M = (color, opcoes = {}) => new THREE.MeshStandardMaterial({ color, roughness: .75, metalness: 0, ...opcoes });

// ---------- materiais (únicos e compartilhados) ----------
export const mat = {
  // transparentes: opacidade controlada pelo modo de visualização
  parede: M(0xf6f7fb, { transparent: true, opacity: .16, depthWrite: false }),
  fachada: M(0xeceef2, { transparent: true, opacity: 1, roughness: .7 }),
  pedra: M(0x7b766f, { transparent: true, opacity: 1, roughness: .85 }),        // base do térreo (granito): diferencia o pavimento
  vidro: M(0x7fb8ff, { transparent: true, opacity: .1, depthWrite: false, roughness: .05, metalness: .25 }),
  // estrutura
  estrutura: M(0x2f3746, { roughness: .42, metalness: .55 }),                // alumínio anodizado: reflete de leve
  friso: M(0xf2f1ec, { roughness: .8 }),                                       // friso de concreto claro em cada pavimento
  laje: M(0xc4c9d6, { roughness: .9 }), corredor: M(0xe3e7f1),
  fundacao: M(0x8b93a6, { roughness: 1 }), telhado: M(0xaab1c2, { roughness: .95 }),
  // entorno
  praca: M(0xdfe3ea, { roughness: 1 }), caminho: M(0xcbd1de, { roughness: 1 }), poste: M(0x4b5368),
  luz: M(0xfff0c0, { emissive: 0xffe3a0, emissiveIntensity: .2 }),
  tronco: M(0x7a5a3a, { roughness: 1 }),
  folhas: [0x4e9f5f, 0x5fb06f, 0x3f8a52, 0x6aa84f].map((c) => M(c, { roughness: .9, flatShading: true })),   // low-poly
  faixa: M(0x1a4be0, { roughness: .5 }),                                   // faixa de identidade entre os andares
  solar: M(0x1d2b5a, { roughness: .25, metalness: .6 }),                   // painéis solares no telhado
  // mobília e detalhes
  madeira: M(0xb98b5e), mesa: M(0xeadbc4, { roughness: .6 }), cadeira: M(0x4a64a8), quadro: M(0x24493a),
  metal: M(0x9aa3b5, { roughness: .35, metalness: .7 }), moldura: M(0xd9dde6, { roughness: .5 }),
  tela: M(0x1b2336, { emissive: 0x2c6cff, emissiveIntensity: .85 }), assento: M(0xb23a48),
  estante: M(0x8a6040), palco: M(0x6e4b33), vaso: M(0xc8b39a, { roughness: .8 }),
  planta: M(0x4aa35f, { flatShading: true }), livros: [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60].map((c) => M(c)),
  elev: M(0x55607a, { metalness: .4 }), elevLuz: M(0xaecbff, { emissive: 0x4a7dd8, emissiveIntensity: .4 }),
  oculto: new THREE.MeshBasicMaterial({ visible: false }),
  // detalhes do prédio e do entorno (js/predio3d/detalhes.js)
  brise: M(0xb57a48, { transparent: true, opacity: 1, roughness: .7 }),   // brises de madeira (some junto com a fachada)
  luzTeto: M(0xffffff, { emissive: 0xfff4dd, emissiveIntensity: .25 }),  // luminárias (acendem à noite)
  antena: M(0xff3b30, { emissive: 0xff2a1f, emissiveIntensity: .8 }),
  catraca: M(0x2bd47d, { emissive: 0x19c46a, emissiveIntensity: .9 }),   // visor verde das catracas do portão
  asfalto: M(0x3d424c, { roughness: 1 }), calcada: M(0xc3c8d1, { roughness: 1 }), faixaRua: M(0xf3f3f0, { roughness: .8 }),
  vidroCarro: M(0x1c2636, { roughness: .2, metalness: .5 }), pneu: M(0x1b1c20, { roughness: .9 }),
  lanterna: M(0xd8262f, { emissive: 0xff1f2a, emissiveIntensity: .4 }),
  carros: [0xd64541, 0x2f6fd6, 0xf1f2f4, 0x2b2f38, 0xe8b931, 0x5f8f74].map((c) => M(c, { roughness: .35, metalness: .45 })),
  terra: M(0x6b4a32, { roughness: 1 }),
  flores: [0xe84a7a, 0xf6c544, 0xffffff, 0xff8a3d].map((c) => M(c, { roughness: .8, flatShading: true })),
  nuvem: M(0xffffff, { roughness: 1, flatShading: true, fog: false }),
};

/** Mancha radial (centro opaco → borda transparente), base das sombras de contato e das poças de luz. */
function texturaRadial() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const ctx = c.getContext("2d"), g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  // alphaMap lê o canal verde: o degradê vai em tons de cinza OPACOS (branco = visível, preto = transparente)
  g.addColorStop(0, "#fff"); g.addColorStop(.4, "#9a9a9a"); g.addColorStop(.75, "#2a2a2a"); g.addColorStop(1, "#000");
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const radial = texturaRadial();
const decalque = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
/** Sombra suave "de contato" sob árvores, carros e bancos: assenta os objetos no chão (sem custo de luz). */
mat.sombraContato = new THREE.MeshBasicMaterial({ color: 0x0b1a12, alphaMap: radial, opacity: .42, ...decalque });
/** Poça de luz amarelada dos postes (só aparece à noite, ver cena.aplicarTema). */
mat.pocaLuz = new THREE.MeshBasicMaterial({ color: 0xffc977, alphaMap: radial, opacity: 0, blending: THREE.AdditiveBlending, ...decalque, visible: false });

// ---------- placas com texto (nome do prédio, número do andar, sinalização) ----------
const textos = new Map(), planos = new Map();
/** Material com texto desenhado num canvas (em cache pelo conteúdo). Acende um pouco à noite (emissivo). */
export function materialTexto(texto, { cor = "#ffffff", fundo = "#1a4be0", largura = 1024, altura = 160, tamanho = 84, peso = 600 } = {}) {
  const chave = [texto, cor, fundo, largura, altura, tamanho, peso].join("|");
  let m = textos.get(chave);
  if (m) return m;
  const c = document.createElement("canvas"); c.width = largura; c.height = altura;
  const ctx = c.getContext("2d");
  ctx.fillStyle = fundo; ctx.fillRect(0, 0, largura, altura);
  ctx.fillStyle = cor; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = `${peso} ${tamanho}px Sora, Figtree, system-ui, sans-serif`;
  ctx.fillText(texto, largura / 2, altura / 2 + 2, largura * .92);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: t, roughness: .55, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .12 });
  textos.set(chave, m);
  return m;
}
/** Plano (de frente para +z) em cache pelo tamanho. */
export function geoPlano(w, h) {
  const k = `${w}|${h}`;
  let g = planos.get(k);
  if (!g) planos.set(k, (g = new THREE.PlaneGeometry(w, h)));
  return g;
}

/** Piso da sala conforme o estado: 3 materiais para todas as salas. O brilho próprio evita que sombra/ACES "lavem" a cor. */
export const matStatus = Object.fromEntries(
  Object.entries(STATUS).map(([chave, s]) => [chave, M(s.hex, { roughness: .55, emissive: s.hex, emissiveIntensity: .3 })])
);
export const COR_STATUS = Object.fromEntries(Object.entries(STATUS).map(([chave, s]) => [chave, new THREE.Color(s.hex)]));
/** Anel da sala selecionada: mantém a cor de status visível por dentro. */
export const matSelecao = new THREE.MeshBasicMaterial({ color: SELECAO.hex, transparent: true, opacity: .8, depthWrite: false });

// ---------- geometrias em cache ----------
const caixas = new Map();
/** BoxGeometry reutilizada por dimensões. */
export function geoCaixa(w, h, d) {
  const chave = `${w}|${h}|${d}`;
  let g = caixas.get(chave);
  if (!g) caixas.set(chave, (g = new THREE.BoxGeometry(w, h, d)));
  return g;
}

const arestas = new Map();
/** Contorno (linhas) de uma caixa, em cache. */
export function geoArestas(w, h, d) {
  const chave = `${w}|${h}|${d}`;
  let g = arestas.get(chave);
  if (!g) arestas.set(chave, (g = new THREE.EdgesGeometry(geoCaixa(w, h, d))));
  return g;
}

const matArestas = new Map();
/** Material de linha por cor de módulo (compartilhado). */
export function matAresta(cor) {
  let m = matArestas.get(cor);
  if (!m) matArestas.set(cor, (m = new THREE.LineBasicMaterial({ color: cor, transparent: true, opacity: .85 })));
  return m;
}
export function definirOpacidadeArestas(v) { for (const m of matArestas.values()) m.opacity = v; }

export const geo = {
  tronco: new THREE.CylinderGeometry(.12, .16, 1, 8).translate(0, .5, 0),
  copaBaixa: new THREE.ConeGeometry(.9, 1.6, 9).translate(0, 1.7, 0),
  copaAlta: new THREE.ConeGeometry(.7, 1.3, 9).translate(0, 2.5, 0),
  poste: new THREE.CylinderGeometry(.06, .08, 2.6, 8).translate(0, 1.3, 0),
  lampada: new THREE.SphereGeometry(.2, 12, 10).translate(0, 2.7, 0),
  tanque: new THREE.CylinderGeometry(.8, .8, 1.3, 20),
  // árvores frondosas e arbustos (esferas de poucos lados = visual low-poly; todas indexadas para fundir no Lote)
  troncoAlto: new THREE.CylinderGeometry(.13, .19, 1.8, 7).translate(0, .9, 0),
  copaRedonda: new THREE.SphereGeometry(1.15, 7, 5).scale(1, .85, 1).translate(0, 2.3, 0),
  copaTopo: new THREE.SphereGeometry(.75, 6, 4).translate(.35, 3.0, .2),
  arbusto: new THREE.SphereGeometry(.55, 6, 4).scale(1, .7, 1).translate(0, .3, 0),
  folhagemVaso: new THREE.SphereGeometry(.38, 6, 4).translate(0, .85, 0),
  // detalhes
  roda: new THREE.CylinderGeometry(.2, .2, .14, 12).rotateZ(Math.PI / 2),
  mastro: new THREE.CylinderGeometry(.04, .06, 4.6, 8).translate(0, 2.3, 0),
  antena: new THREE.CylinderGeometry(.03, .06, 3, 6).translate(0, 1.5, 0),
  bolinha: new THREE.SphereGeometry(.12, 8, 6),
  canteiro: new THREE.CylinderGeometry(1.3, 1.35, .28, 18).translate(0, .14, 0),
  terraCanteiro: new THREE.CylinderGeometry(1.18, 1.18, .3, 18).translate(0, .15, 0),
  flor: new THREE.SphereGeometry(.14, 5, 3),
  arco: new THREE.TorusGeometry(.32, .028, 6, 14, Math.PI).rotateY(Math.PI / 2),   // suporte de bicicleta (U invertido)
  rodaBike: new THREE.TorusGeometry(.28, .025, 6, 16).rotateY(Math.PI / 2),
  nuvem: new THREE.SphereGeometry(1, 7, 5),
  lente: new THREE.CylinderGeometry(.07, .07, .12, 10).rotateX(Math.PI / 2),
  disco: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),   // decalque no chão (sombra de contato / poça de luz)
};

// ---------- Lote: funde geometrias estáticas por material ----------
const SOMBRA = { sombra: true, recebe: true };
export const OPC = {
  casco: SOMBRA,                                   // estrutura: projeta e recebe sombra
  mobilia: { sombra: false, recebe: true },        // móveis: só recebem
  translucido: { sombra: false, recebe: false },   // paredes/vidro: sem sombra
};

export class Lote {
  /** `padrao`: sombra/recebe para o que for adicionado sem opções (ex.: móveis projetam sombra). */
  constructor(padrao = OPC.mobilia) { this.grupos = new Map(); this.padrao = padrao; }

  /** Adiciona uma cópia da geometria já transformada por `matriz`. */
  add(geometria, material, matriz, opcoes = this.padrao) {
    const chave = `${material.uuid}|${opcoes.sombra}|${opcoes.recebe}`;
    let grupo = this.grupos.get(chave);
    if (!grupo) this.grupos.set(chave, (grupo = { material, opcoes, geos: [] }));
    grupo.geos.push(geometria.clone().applyMatrix4(matriz));
  }

  /** Cria uma malha por material dentro de `pai` e esvazia o lote. */
  construir(pai) {
    for (const { material, opcoes, geos } of this.grupos.values()) {
      const fundida = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!fundida) throw new Error("Falha ao fundir geometrias (atributos incompatíveis).");
      if (geos.length > 1) geos.forEach((g) => g.dispose());
      const linha = material.isLineBasicMaterial;
      const obj = linha ? new THREE.LineSegments(fundida, material) : new THREE.Mesh(fundida, material);
      obj.castShadow = opcoes.sombra;
      obj.receiveShadow = opcoes.recebe && !linha;
      obj.userData.fundida = true;          // geometria própria: precisa de dispose ao descartar
      pai.add(obj);
    }
    this.grupos.clear();
  }
}

/** Atalho para desenhar caixas num Lote a partir de um sistema de coordenadas local. */
export class Pincel {
  constructor(lote, base = new THREE.Matrix4()) { this.lote = lote; this.base = base; }

  caixa(w, h, d, material, x, y, z, opcoes) {
    const m = new THREE.Matrix4().makeTranslation(x, y, z).premultiply(this.base);
    this.lote.add(geoCaixa(w, h, d), material, m, opcoes);
  }

  /** Qualquer geometria, com matriz local (posição/escala). */
  forma(geometria, material, matrizLocal, opcoes) {
    this.lote.add(geometria, material, matrizLocal.clone().premultiply(this.base), opcoes);
  }
}

const _escalaDecalque = new THREE.Vector3();
/** Sombra de contato (oval suave) no chão, centrada em (x, z), com `largura` × `comprimento` e rotação em Y. */
export function sombraContato(p, x, y, z, largura, comprimento = largura, rot = 0) {
  const m = new THREE.Matrix4().makeRotationY(rot).scale(_escalaDecalque.set(largura, 1, comprimento)).setPosition(x, y, z);
  p.forma(geo.disco, mat.sombraContato, m, OPC.translucido);
}
/** Poça de luz de um poste, de raio `r`, no chão. */
export function pocaDeLuz(p, x, y, z, r = 2.6) {
  p.forma(geo.disco, mat.pocaLuz, new THREE.Matrix4().makeScale(r * 2, 1, r * 2).setPosition(x, y, z), OPC.translucido);
}

/** Matriz de translação + rotação em Y (posição de uma sala/lado dentro do andar). */
export const matrizPosRot = (x, z, rotY = 0) => new THREE.Matrix4().makeRotationY(rotY).setPosition(x, 0, z);
