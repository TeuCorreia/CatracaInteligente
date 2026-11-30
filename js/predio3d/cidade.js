// ============================================================
// PRÉDIO 3D — a cidade em volta do campus
// Ruas (atrás e dos lados), casas com cerca e jardineira, lojas nas esquinas,
// árvores e morros no horizonte, carros e pedestres andando nas calçadas.
// Tudo o que é parado vai para o Lote do entorno (poucas malhas, uma por
// textura); carros e pessoas são grupos próprios porque se movem.
// Modelos: Kenney City Kit Suburban/Commercial (CC0). Sem os modelos, as
// ruas e as pessoas continuam (as casas simplesmente não aparecem).
// ============================================================
import * as THREE from "three";
import { mat, Lote, Pincel, OPC, sombraContato, pocaDeLuz, geo } from "./recursos.js";
import { desenharModelo, tamanhoModelo, CASAS, PREDIOS, ARVORES } from "./modelos.js";
import { criarPessoa, balancar } from "./pessoas.js";

const CHAO = -.6;
const m4 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const toque = matchMedia("(pointer: coarse)").matches;
// morros do horizonte: meia-esfera achatada, facetada (combina com o low-poly); sem sombra
const geoMorro = new THREE.SphereGeometry(1, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2);
const matMorro = new THREE.MeshStandardMaterial({ color: 0x7d9c77, roughness: 1, flatShading: true });
const SEM_SOMBRA = { sombra: false, recebe: false };   // celular: menos pedestres (cada pessoa são ~10 malhas)

/** Poste com poça de luz (à noite). */
function poste(p, x, z, y = CHAO + .085) {
  pocaDeLuz(p, x, y, z, 2.8);
  const m = m4(x, CHAO, z);
  p.forma(geo.poste, mat.poste, m, OPC.casco); p.forma(geo.lampada, mat.luz, m, OPC.mobilia);
}

/**
 * Rua reta com calçadas, meio-fio, faixa tracejada e postes.
 * `eixo` "x": corre ao longo de x, centrada em z = `centro`; "z": ao longo de z, centrada em x = `centro`.
 */
function rua(p, { eixo, centro, de, ate, postes = 14 }) {
  const comp = ate - de, meio = (de + ate) / 2;
  // caixa(largura, altura, profundidade, material, x, y, z) já orientada pelo eixo da rua
  const faixa = (larg, alt, mat_, desloc, y, compr = comp, pos = meio) =>
    eixo === "x" ? p.caixa(compr, alt, larg, mat_, pos, y, centro + desloc, OPC.mobilia)
                 : p.caixa(larg, alt, compr, mat_, centro + desloc, y, pos, OPC.mobilia);
  faixa(6, .08, mat.asfalto, 0, CHAO + .01);
  for (const s of [-1, 1]) {
    faixa(1.6, .12, mat.calcada, s * 3.8, CHAO + .02);
    faixa(.12, .16, mat.laje, s * 3.0, CHAO + .04);
  }
  for (let t = de + 3; t <= ate - 3; t += 4.5) faixa(.14, .01, mat.faixaRua, 0, CHAO + .055, 2.2, t);
  for (let t = de + 6; t <= ate - 4; t += postes) {
    const [x, z] = eixo === "x" ? [t, centro - 3.9] : [centro - 3.9, t];
    poste(p, x, z);
  }
}

/** Uma casa com quintal: cerca na frente, jardineira e sombra de contato. `rot` = para onde a frente olha. */
function casa(p, nome, x, z, rot, i) {
  const largura = 7.2 + (i % 3) * .7;
  sombraContato(p, x, CHAO - .005, z, largura * 1.25, largura * 1.15, rot);
  // nos modelos do City Kit a fachada (porta) olha para -z: gira meia-volta para a frente olhar para `rot`
  if (!desenharModelo(p, nome, { x, y: CHAO - .02, z, rot: rot + Math.PI, largura }, OPC.casco)) return;
  // cerca baixa e jardineira na frente do lote
  const fx = Math.sin(rot), fz = Math.cos(rot), lx = Math.cos(rot), lz = -Math.sin(rot);
  for (const s of [-1, 1]) {
    desenharModelo(p, "cerca", { x: x + fx * 5.4 + lx * s * 2.6, y: CHAO - .02, z: z + fz * 5.4 + lz * s * 2.6, rot, largura: 3.2 }, OPC.mobilia);
  }
  if (i % 2 === 0) desenharModelo(p, "jardineira", { x: x + fx * 4.6 + lx * 3.4, y: CHAO - .02, z: z + fz * 4.6 + lz * 3.4, rot, largura: 1.6 }, OPC.mobilia);
}

/** Árvore de rua (entre as casas). */
function arvoreDeRua(p, x, z, i) {
  const nome = ARVORES[(i * 4 + 2) % ARVORES.length], tam = .85 + (i % 4) * .1;
  sombraContato(p, x, CHAO - .01, z, (nome.startsWith("pinheiro") ? 2.3 : 3.0) * tam);
  desenharModelo(p, nome, { x, y: CHAO - .02, z, rot: i * 1.7, altura: (nome.startsWith("pinheiro") ? 4.6 : 3.8) * tam }, OPC.casco);
}

/** Carro que anda numa rua (grupo próprio). */
function carroAndando(grp, modelo, { eixo, faixa, dir, pos, min, max, v }) {
  const lote = new Lote(), g = new THREE.Group(), lp = new Pincel(lote);
  sombraContato(lp, 0, .012, 0, 2.3, 4);
  if (!desenharModelo(lp, modelo, { comprimento: 3.1 }, OPC.casco)) return null;
  lote.construir(g);
  g.traverse((o) => { o.castShadow = false; });   // anda: não entra na sombra estática do sol (tem a sombra de contato)
  // frente do modelo em +z: ao longo de x gira ±90°, ao longo de z gira 0/180°
  g.rotation.y = eixo === "x" ? dir * Math.PI / 2 : dir > 0 ? 0 : Math.PI;
  if (eixo === "x") g.position.set(pos, CHAO + .05, faixa); else g.position.set(faixa, CHAO + .05, pos);
  grp.add(g);
  return { g, eixo, dir, v, min, max };
}

/** Pedestre andando numa calçada (ou no caminho até o portão). `vaiEVolta`: dá meia-volta nas pontas. */
function pedestre(grp, i, { eixo, linha, pos, min, max, dir, v, vaiEVolta = false }) {
  const pessoa = criarPessoa(40 + i * 3, { mochila: i % 3 !== 1 });
  if (eixo === "x") pessoa.g.position.set(pos, CHAO + .08, linha); else pessoa.g.position.set(linha, CHAO + .08, pos);
  pessoa.g.traverse((o) => { o.castShadow = false; });
  grp.add(pessoa.g);
  return Object.assign(pessoa, { eixo, dir, v, min, max, vaiEVolta, pos });
}

/**
 * Monta a cidade em volta do campus (largura W, profundidade D; a rua da frente fica em zRua).
 * @returns {{ carros: object[], pedestres: object[] }} o que se move (ver animarCidade)
 */
export function criarCidade(p, grp, W, D, zRua) {
  const frente = D / 2, zTras = -(frente + 24), xLado = W / 2 + 30;
  const LIM = 72;   // até onde a cidade vai em x (depois disso a névoa já esconde)

  // ---------- ruas: atrás do campus e nas laterais (a da frente já existe) ----------
  rua(p, { eixo: "x", centro: zTras, de: -140, ate: 140 });
  for (const s of [-1, 1]) rua(p, { eixo: "z", centro: s * xLado, de: zTras - 3, ate: zRua + 3, postes: 13 });
  // faixas de pedestres e linhas de parada nos cruzamentos das ruas laterais
  for (const s of [-1, 1]) for (const [zc, sentido] of [[zRua - 6.2, -1], [zTras + 6.2, 1]]) {
    for (let i = -3; i <= 3; i++) p.caixa(5.2, .01, .45, mat.faixaRua, s * xLado, CHAO + .056, zc + i * .82, OPC.mobilia);
    p.caixa(2.8, .01, .22, mat.faixaRua, s * xLado + 1.5, CHAO + .056, zc - sentido * 3.6, OPC.mobilia);
  }
  // e na rua da frente, em frente às calçadas das laterais
  for (const s of [-1, 1]) for (let i = -3; i <= 3; i++) p.caixa(.45, .01, 5.2, mat.faixaRua, s * (xLado - 6.2) + i * .82, CHAO + .056, zRua, OPC.mobilia);

  let i = 0;
  // ---------- casas do outro lado da rua da frente (olhando para a rua) ----------
  for (let x = -LIM + 4; x <= LIM - 4; x += 11) {
    casa(p, CASAS[i % CASAS.length], x, zRua + 12.5, Math.PI, i);
    arvoreDeRua(p, x + 5.5, zRua + 7.2, i++);
  }
  // ---------- casas atrás do campus, do outro lado da rua de trás ----------
  for (let x = -LIM + 9; x <= LIM - 4; x += 11) {
    casa(p, CASAS[(i * 5) % CASAS.length], x, zTras - 12.5, 0, i);
    arvoreDeRua(p, x + 5.5, zTras - 7.2, i++);
  }
  // ---------- casas nas ruas laterais (lado de fora), olhando para dentro ----------
  for (const s of [-1, 1]) {
    for (let z = zTras + 12; z <= zRua - 24; z += 11) {
      casa(p, CASAS[(i * 7) % CASAS.length], s * (xLado + 12.5), z, -s * Math.PI / 2, i);
      arvoreDeRua(p, s * (xLado + 7.2), z + 5.5, i++);
    }
  }
  // ---------- lojas nas esquinas da rua da frente (lado do campus), com guarda-sóis ----------
  for (const s of [-1, 1]) {
    for (let x = xLado + 9, k = 0; x <= LIM; x += 10, k++) {
      const nome = PREDIOS[(k * 2 + (s > 0 ? 1 : 0)) % PREDIOS.length];
      sombraContato(p, s * x, CHAO - .005, zRua - 12, 10, 9);
      desenharModelo(p, nome, { x: s * x, y: CHAO - .02, z: zRua - 12, rot: Math.PI, altura: 9 + (k % 3) * 2.5 }, OPC.casco);   // vitrine para a rua
      if (k % 2 === 0) desenharModelo(p, "guardaSol", { x: s * x + 2.5, y: CHAO + .06, z: zRua - 5.6, altura: 2.4 }, OPC.mobilia);
    }
  }
  // ---------- pano de fundo: cinturão de árvores e morros distantes (a névoa transforma em silhueta) ----------
  for (let i = 0; i < 120; i++) {
    const ang = (i / 120) * Math.PI * 2 + Math.sin(i * 12.9) * .02;
    const raio = 92 + ((i * 37) % 23);
    const x = Math.cos(ang) * raio * 1.15, z = Math.sin(ang) * raio;
    const nome = ARVORES[(i * 7) % ARVORES.length], tam = 1 + ((i * 13) % 7) / 10;
    desenharModelo(p, nome, { x, y: CHAO - .02, z, rot: i * 2.3, altura: (nome.startsWith("pinheiro") ? 6 : 5) * tam }, OPC.mobilia);
  }
  for (let i = 0; i < 18; i++) {
    const ang = (i / 18) * Math.PI * 2 + .17, raio = 175 + (i % 4) * 18;
    // colinas baixas e largas (relevo distante), não cúpulas: altura pequena perto da largura
    const m = new THREE.Matrix4().makeRotationY(-ang + (i % 3) * .4).scale(new THREE.Vector3(70 + (i % 3) * 22, 5 + (i % 4) * 2.2, 36 + (i % 2) * 14))
      .setPosition(Math.cos(ang) * raio * 1.1, CHAO - 1.2, Math.sin(ang) * raio);
    p.forma(geoMorro, matMorro, m, SEM_SOMBRA);
  }

  // ---------- carros andando nas ruas novas ----------
  const carros = [
    carroAndando(grp, "hatch", { eixo: "x", faixa: zTras + 1.5, dir: 1, pos: -40, min: -75, max: 75, v: 5.5 }),
    carroAndando(grp, "van", { eixo: "x", faixa: zTras - 1.5, dir: -1, pos: 30, min: -75, max: 75, v: 4.6 }),
    carroAndando(grp, "sedan", { eixo: "z", faixa: -xLado + 1.5, dir: 1, pos: 0, min: zTras, max: zRua, v: 4.2 }),
    carroAndando(grp, "policia", { eixo: "z", faixa: xLado - 1.5, dir: -1, pos: 10, min: zTras, max: zRua, v: 5 }),
  ].filter(Boolean);

  // ---------- pedestres: calçadas das ruas e o caminho até as catracas ----------
  const pedestres = [];
  const n = toque ? 6 : 16;
  for (let j = 0; j < n; j++) {
    const tipo = j % 4;
    if (tipo === 3) {   // caminho: da calçada até o portão das catracas e de volta
      pedestres.push(pedestre(grp, j, { eixo: "z", linha: (j % 8 < 4 ? -.7 : .7), pos: frente + 8 + (j * 3.1) % 12, min: frente + 5.6, max: zRua - 4, dir: j % 2 ? 1 : -1, v: .9, vaiEVolta: true }));
    } else {
      const zLinha = tipo === 0 ? zRua - 3.8 : tipo === 1 ? zRua + 3.8 : zTras + (j % 2 ? 3.8 : -3.8);
      pedestres.push(pedestre(grp, j, { eixo: "x", linha: zLinha + (j % 2 ? .3 : -.3), pos: -60 + (j * 17) % 120, min: -LIM, max: LIM, dir: j % 2 ? 1 : -1, v: .8 + (j % 3) * .2 }));
    }
  }
  return { carros, pedestres, temCasas: !!tamanhoModelo("casa-a") };
}

/** Pedestres andando (indo e voltando) nos caminhos do campus. */
export function pedestresNosCaminhos(grp, caminhos) {
  const lista = [];
  caminhos.forEach((c, i) => {
    const n = toque ? 1 : 2;
    for (let j = 0; j < n; j++) {
      lista.push(pedestre(grp, 20 + i * 2 + j, { eixo: c.eixo, linha: c.linha + (j ? .45 : -.45), pos: c.de + (c.ate - c.de) * (.25 + j * .45),
        min: c.de, max: c.ate, dir: j ? 1 : -1, v: .85 + j * .15, vaiEVolta: true }));
    }
  });
  return lista;
}

/** Move carros e pedestres da cidade. */
export function animarCidade({ carros, pedestres }, dt, t) {
  for (const c of carros) {
    const eixo = c.eixo;
    c.g.position[eixo] += c.dir * c.v * dt;
    if (c.g.position[eixo] > c.max) c.g.position[eixo] = c.min; else if (c.g.position[eixo] < c.min) c.g.position[eixo] = c.max;
  }
  for (const pe of pedestres) {
    pe.pos += pe.dir * pe.v * dt;
    if (pe.pos > pe.max || pe.pos < pe.min) {
      if (pe.vaiEVolta) { pe.dir *= -1; pe.pos = THREE.MathUtils.clamp(pe.pos, pe.min, pe.max); }
      else pe.pos = pe.pos > pe.max ? pe.min : pe.max;
    }
    pe.g.position[pe.eixo] = pe.pos;
    // de frente para onde anda (o modelo olha para +z)
    pe.g.rotation.y = pe.eixo === "x" ? pe.dir * Math.PI / 2 : pe.dir > 0 ? 0 : Math.PI;
    balancar(pe, t * pe.v * 7);
  }
}
