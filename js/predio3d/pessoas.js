// ============================================================
// PRÉDIO 3D — pessoas (alunos/professores/pedestres)
// Cada pessoa tem 5 malhas: corpo (tronco, pescoço, cabeça, cabelo, olhos e mochila fundidos) e os
// quatro membros (perna+sapato, braço+mão), que giram ao andar. Todas usam UM material com cor por
// vértice, e as geometrias fundidas ficam em cache por combinação de roupa/pele/cabelo:
// 30 pessoas custam ~150 chamadas de desenho (antes ~400).
// ============================================================
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const G = {
  perna: new THREE.CapsuleGeometry(.05, .34, 3, 8).translate(0, -.22, 0),
  sapato: new THREE.BoxGeometry(.09, .05, .16).translate(0, -.44, .03),
  braco: new THREE.CapsuleGeometry(.038, .28, 3, 8).translate(0, -.17, 0),
  mao: new THREE.SphereGeometry(.042, 8, 6).translate(0, -.35, 0),
  torso: new THREE.CapsuleGeometry(.13, .26, 4, 12),
  pescoco: new THREE.CylinderGeometry(.04, .045, .06, 8),
  cabeca: new THREE.SphereGeometry(.1, 16, 12),
  cabeloCurto: new THREE.SphereGeometry(.106, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.1),
  cabeloLongo: new THREE.CapsuleGeometry(.1, .14, 3, 12).translate(0, -.06, -.025),
  olho: new THREE.SphereGeometry(.013, 6, 4),
  mochila: new THREE.BoxGeometry(.22, .26, .1),
};
const camisas = [0xe4572e, 0x29a19c, 0xf3a712, 0x5b7fe0, 0x3e8e7e, 0x4caf72, 0xd94f70, 0x2d3a5c];
const calcas = [0x2b3350, 0x4a5568, 0x1f4e79, 0x5d4037];
const peles = [0xf1c9a5, 0xd9a577, 0xa8704a, 0x7a4b30];
const cabelos = [0x2a1c14, 0x5a3a22, 0x111111, 0xc9a45c];
const mochilas = [0x37474f, 0xc62828, 0x1565c0];
const SAPATO = 0x1c1f26, OLHO = 0x111111;

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .72 });

/** Cópia da geometria, deslocada, com uma cor em todos os vértices (só posição/normal/cor: todas fundem). */
function pintada(geo, cor, x = 0, y = 0, z = 0) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", geo.attributes.position.clone());
  g.setAttribute("normal", geo.attributes.normal.clone());
  g.setIndex(geo.index.clone());
  g.translate(x, y, z);
  const c = new THREE.Color(cor), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

const cache = new Map();
const emCache = (chave, fazer) => { let g = cache.get(chave); if (!g) cache.set(chave, (g = fazer())); return g; };

/** Cria uma pessoa; `i` escolhe de forma determinística roupa, pele e cabelo. */
export function criarPessoa(i, { mochila = false } = {}) {
  const camisa = camisas[i % camisas.length], calca = calcas[(i * 5) % calcas.length];
  const pele = peles[i % peles.length], cabelo = cabelos[(i * 3) % cabelos.length], longo = i % 3 === 1;
  const corMochila = mochilas[i % mochilas.length];

  const corpo = emCache(`c|${camisa}|${pele}|${cabelo}|${longo}|${mochila ? corMochila : 0}`, () => mergeGeometries([
    pintada(G.torso, camisa, 0, .72, 0),
    pintada(G.pescoco, pele, 0, .97, 0),
    pintada(G.cabeca, pele, 0, 1.08, 0),
    pintada(longo ? G.cabeloLongo : G.cabeloCurto, cabelo, 0, 1.1, 0),
    pintada(G.olho, OLHO, -.035, 1.09, .092),
    pintada(G.olho, OLHO, .035, 1.09, .092),
    ...(mochila ? [pintada(G.mochila, corMochila, 0, .76, -.18)] : []),
  ]));
  const perna = emCache(`p|${calca}`, () => mergeGeometries([pintada(G.perna, calca), pintada(G.sapato, SAPATO)]));
  const braco = emCache(`b|${camisa}|${pele}`, () => mergeGeometries([pintada(G.braco, camisa), pintada(G.mao, pele)]));

  const malha = (geo, x, y) => { const o = new THREE.Mesh(geo, material); o.position.set(x, y, 0); o.castShadow = true; return o; };
  const g = new THREE.Group();
  const pernaE = malha(perna, -.07, .5), pernaD = malha(perna, .07, .5), bracoE = malha(braco, -.18, .9), bracoD = malha(braco, .18, .9);
  g.add(malha(corpo, 0, 0), pernaE, pernaD, bracoE, bracoD);
  g.scale.setScalar(1.15);
  return { g, pernaE, pernaD, bracoE, bracoD, fase: i * 1.7 };
}

/** Balanço de braços e pernas ao andar. */
export function balancar(p, t, amplitude = .7) {
  const s = Math.sin(t + p.fase) * amplitude;
  p.pernaE.rotation.x = s; p.pernaD.rotation.x = -s;
  p.bracoE.rotation.x = -s * .8; p.bracoD.rotation.x = s * .8;
}
