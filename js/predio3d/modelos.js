// ============================================================
// PRÉDIO 3D — modelos prontos (.glb) do Kenney (CC0, www.kenney.nl)
//
// Cada modelo é carregado uma vez, "achatado" em partes { geometria, material }
// com a base no chão (y = 0) e o centro em x/z = 0. Depois ele é desenhado com
// desenharModelo(pincel, nome, ...) dentro do mesmo Lote do resto do prédio:
// as cópias viram poucas malhas (uma por material), então 100 cadeiras custam
// o mesmo número de chamadas de desenho que uma.
//
// Se um arquivo não carregar (sem internet, arquivo ausente), desenharModelo
// devolve false e quem chamou desenha a versão procedural antiga (plano B).
// ============================================================
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const PASTA = "assets/modelos/";
const ARQUIVOS = {
  // natureza
  arvore: "natureza/tree_default.glb", carvalho: "natureza/tree_oak.glb", arvoreDetalhada: "natureza/tree_detailed.glb",
  arvoreGorda: "natureza/tree_fat.glb", arvoreCone: "natureza/tree_cone.glb", arvoreSimples: "natureza/tree_simple.glb",
  pinheiro: "natureza/tree_pineRoundA.glb", pinheiro2: "natureza/tree_pineRoundC.glb", pinheiroAlto: "natureza/tree_pineTallA_detailed.glb",
  arbusto: "natureza/plant_bushLarge.glb", arbustoDetalhado: "natureza/plant_bushDetailed.glb", arbustoPequeno: "natureza/plant_bush.glb",
  florVermelha: "natureza/flower_redA.glb", florAmarela: "natureza/flower_yellowA.glb", florRoxa: "natureza/flower_purpleA.glb",
  capim: "natureza/grass_large.glb", pedra: "natureza/rock_smallA.glb", pedraChata: "natureza/rock_smallFlatA.glb",
  // carros
  sedan: "carros/sedan.glb", suv: "carros/suv.glb", taxi: "carros/taxi.glb", van: "carros/van.glb", hatch: "carros/hatchback-sports.glb",
  policia: "carros/police.glb", entrega: "carros/delivery.glb", sedanEsporte: "carros/sedan-sports.glb", suvLuxo: "carros/suv-luxury.glb",
  // móveis
  cadeira: "moveis/chair.glb", cadeiraEscritorio: "moveis/chairDesk.glb", escrivaninha: "moveis/desk.glb", mesa: "moveis/table.glb",
  estante: "moveis/bookcaseOpen.glb", livros: "moveis/books.glb", vaso: "moveis/pottedPlant.glb", vasinho: "moveis/plantSmall1.glb",
  monitor: "moveis/computerScreen.glb", notebook: "moveis/laptop.glb", lixeira: "moveis/trashcan.glb", banco: "moveis/benchCushion.glb",
  sofa: "moveis/loungeSofa.glb", mesinha: "moveis/tableCoffee.glb", caixaSom: "moveis/speaker.glb",
  // cidade em volta (City Kit Suburban / Commercial)
  ...Object.fromEntries("abcdefghklpt".split("").map((l) => [`casa-${l}`, `casas/casa-${l}.glb`])),
  cerca: "casas/cerca.glb", jardineira: "casas/jardineira.glb",
  ...Object.fromEntries("abcdefghi".split("").map((l) => [`predio-${l}`, `comercio/predio-${l}.glb`])),
  ...Object.fromEntries("abce".split("").map((l) => [`torre-${l}`, `comercio/torre-${l}.glb`])),
  ...Object.fromEntries("abcdefgh".split("").map((l) => [`fundo-${l}`, `comercio/fundo-${l}.glb`])),
  "fundo-largo-a": "comercio/fundo-largo-a.glb", "fundo-largo-b": "comercio/fundo-largo-b.glb", guardaSol: "comercio/guarda-sol.glb",
};
export const CASAS = "abcdefghklpt".split("").map((l) => `casa-${l}`);
export const PREDIOS = "abcdefghi".split("").map((l) => `predio-${l}`);
export const TORRES = "abce".split("").map((l) => `torre-${l}`);
export const FUNDO = [..."abcdefgh".split("").map((l) => `fundo-${l}`), "fundo-largo-a", "fundo-largo-b"];
export const CARROS = ["sedan", "suv", "taxi", "van", "hatch", "sedanEsporte", "suvLuxo", "entrega", "policia"];
export const ARVORES = ["arvore", "carvalho", "arvoreDetalhada", "arvoreGorda", "arvoreCone", "pinheiro", "pinheiro2", "pinheiroAlto", "arvoreSimples"];

// Paleta da cena: as folhas do Kenney vêm verde-água; aqui elas entram na mesma família de verdes do gramado e
// dos arbustos, e os troncos num marrom mais terroso. O resto (madeira dos móveis, carros) fica como veio.
const PALETA = {
  leafsGreen: 0x5aab62, leafsDark: 0x3e8c57, leafsFall: 0xe0a33b, grass: 0x6bb86b, plant: 0x52a865,
  woodBark: 0x8e6243, woodBarkDark: 0x74513a,
};

const modelos = new Map();     // nome -> { partes: [{ geometria, material }], tamanho: Vector3 }
const materiais = new Map();   // um material por nome+cor: "wood" da mesa e da cadeira viram o mesmo (menos malhas)

/** Material do glTF → material compartilhado, sem brilho metálico exagerado (o padrão do glTF é metal = 1). */
function materialComum(m, pasta) {
  // a textura (colormap) é a mesma para todos os modelos de uma pasta: um material por pasta, não por arquivo
  const chave = `${pasta}|${m.name}|${m.color?.getHexString()}|${m.map ? "tex" : ""}`;
  let comum = materiais.get(chave);
  if (!comum) {
    const metal = /metal/i.test(m.name ?? "");
    comum = new THREE.MeshStandardMaterial({
      name: m.name, color: PALETA[m.name] !== undefined ? new THREE.Color(PALETA[m.name]) : m.color, map: m.map ?? null,
      roughness: m.map ? .55 : metal ? .45 : .82, metalness: m.map ? .15 : metal ? .35 : 0,
      flatShading: !m.map,                       // facetas visíveis: o mesmo visual low-poly do resto da cena
    });
    materiais.set(chave, comum);
  }
  return comum;
}

/** Deixa só posição/normal/uv e sempre indexada: assim todas as cópias de um material se fundem no Lote. */
function geometriaLimpa(g) {
  const limpa = new THREE.BufferGeometry();
  for (const nome of ["position", "normal", "uv"]) if (g.attributes[nome]) limpa.setAttribute(nome, g.attributes[nome].clone());
  if (!limpa.attributes.uv) limpa.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(limpa.attributes.position.count * 2), 2));
  limpa.setIndex(g.index ? g.index.clone() : [...Array(limpa.attributes.position.count).keys()]);
  return limpa;
}

function achatar(cena, pasta) {
  cena.updateMatrixWorld(true);
  const partes = [], caixa = new THREE.Box3();
  cena.traverse((o) => {
    if (!o.isMesh) return;
    const geometria = geometriaLimpa(o.geometry).applyMatrix4(o.matrixWorld);
    geometria.computeBoundingBox(); caixa.union(geometria.boundingBox);
    const lista = Array.isArray(o.material) ? o.material : [o.material];
    if (lista.length === 1) partes.push({ geometria, material: materialComum(lista[0], pasta) });
    else for (const grupo of o.geometry.groups) {   // malha com vários materiais: separa por grupo
      const pedaco = geometria.clone();
      pedaco.setIndex(geometria.index.array.slice(grupo.start, grupo.start + grupo.count));
      partes.push({ geometria: pedaco, material: materialComum(lista[grupo.materialIndex], pasta) });
    }
  });
  // base no chão, centro em x/z = 0
  const centro = caixa.getCenter(new THREE.Vector3());
  const ajuste = new THREE.Matrix4().makeTranslation(-centro.x, -caixa.min.y, -centro.z);
  partes.forEach((p) => p.geometria.applyMatrix4(ajuste));
  return { partes, tamanho: caixa.getSize(new THREE.Vector3()) };
}

/** Carrega todos os modelos (em paralelo). Nunca rejeita: o que falhar fica de fora e usa o plano B. */
export async function carregarModelos() {
  const loader = new GLTFLoader();
  const resultados = await Promise.allSettled(Object.entries(ARQUIVOS).map(async ([nome, arquivo]) => {
    const gltf = await loader.loadAsync(PASTA + arquivo);
    modelos.set(nome, achatar(gltf.scene, arquivo.split("/")[0]));
  }));
  const falhas = resultados.filter((r) => r.status === "rejected");
  if (falhas.length) console.warn(`Prédio 3D: ${falhas.length} modelo(s) não carregaram; usando a versão desenhada no código.`, falhas[0].reason);
  return modelos.size;
}

export const temModelo = (nome) => modelos.has(nome);
export const tamanhoModelo = (nome) => modelos.get(nome)?.tamanho ?? null;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);
/**
 * Desenha o modelo `nome` no pincel (Lote), com a base em y e o centro em (x, z).
 * Tamanho: `altura`, `largura` (x) ou `comprimento` (z) escalam por igual; `caixa: [l, a, c]` estica cada eixo.
 * @returns {boolean} false se o modelo não está disponível (o chamador desenha o plano B)
 */
export function desenharModelo(p, nome, { x = 0, y = 0, z = 0, rot = 0, altura, largura, comprimento, caixa, escala = 1 } = {}, opcoes) {
  const m = modelos.get(nome);
  if (!m) return false;
  const t = m.tamanho;
  if (caixa) _s.set(caixa[0] / t.x, caixa[1] / t.y, caixa[2] / t.z);
  else {
    const k = altura ? altura / t.y : largura ? largura / t.x : comprimento ? comprimento / t.z : escala;
    _s.setScalar(k);
  }
  _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(_y, rot), _s);
  for (const parte of m.partes) p.forma(parte.geometria, parte.material, _m, opcoes);
  return true;
}

/** Materiais dos modelos (para o tema escuro escurecer um pouco as folhas, por exemplo). */
export const materiaisModelos = () => [...materiais.values()];
