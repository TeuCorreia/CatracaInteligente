// ============================================================
// PRÉDIO 3D — construção da geometria a partir da lista de salas
//
// Estrutura: um único prédio (fundação, andares empilhados, fachada de vidro,
// telhado, entrada). Cada andar tem um corredor central e salas dos dois lados,
// em ordem numérica. A largura do prédio cresce com a quantidade de salas do
// andar mais cheio; a altura cresce com a quantidade de andares.
//
// Desempenho: tudo que é estático é fundido em poucas malhas (Lote); só os
// pisos das salas, os volumes de status e as pessoas continuam individuais.
// ============================================================
import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { RW, RD, COR, PAD, FH, WH, T, SALA_L, SALA_P, CORES_MODULO, porNumero } from "./config.js";
import { mat, matStatus, matSelecao, geo, geoCaixa, geoArestas, matAresta, Lote, Pincel, OPC, matrizPosRot, sombraContato, pocaDeLuz, materialTexto, geoPlano } from "./recursos.js";
import { criarPessoa } from "./pessoas.js";
import { mobiliar } from "./mobilia.js";
import { detalharEntorno, brises } from "./detalhes.js";
import { desenharModelo, ARVORES } from "./modelos.js";

const matriz = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

// ---------- fachada de um andar ----------
function fachada(lote, W, D, terreo) {
  const lado = (comprimento, x, z, rot) => {
    const p = new Pincel(lote, matrizPosRot(x, z, rot));
    const base = terreo ? mat.pedra : mat.fachada;                                  // térreo em granito, andares em painel claro
    p.caixa(comprimento, .9, .14, base, 0, .45, 0, OPC.casco);                       // peitoril
    p.caixa(comprimento, .4, .14, mat.fachada, 0, WH - .2, 0, OPC.casco);            // verga
    p.caixa(comprimento, WH - 1.3, .05, mat.vidro, 0, .9 + (WH - 1.3) / 2, 0, OPC.translucido);
    p.caixa(comprimento, .05, .09, mat.estrutura, 0, .9 + (WH - 1.3) * .62, 0, OPC.casco);   // travessa do caixilho
    p.caixa(comprimento + .1, .06, .3, mat.estrutura, 0, .92, .1, OPC.casco);                 // pingadeira do peitoril
    const vaos = Math.max(2, Math.round(comprimento / RW));
    for (let i = 0; i <= vaos; i++) p.caixa(.1, WH, .18, mat.estrutura, -comprimento / 2 + (comprimento / vaos) * i, WH / 2, 0, OPC.casco);
    for (let i = 0; i < vaos; i++) p.caixa(.04, WH - 1.3, .08, mat.estrutura, -comprimento / 2 + (comprimento / vaos) * (i + .5), .9 + (WH - 1.3) / 2, 0, OPC.casco);   // montante intermediário
  };
  lado(W, 0, D / 2, 0); lado(W, 0, -D / 2, 0);
  lado(D, W / 2, 0, Math.PI / 2); lado(D, -W / 2, 0, Math.PI / 2);
  const cantos = new Pincel(lote);
  for (const a of [-1, 1]) for (const b of [-1, 1]) cantos.caixa(.34, WH, .34, mat.estrutura, a * W / 2, WH / 2, b * D / 2, OPC.casco);
  brises(cantos, W, D, WH, terreo);
}

function entrada(p, D) {
  const z0 = D / 2;
  // pórtico: moldura escura que salta da fachada e marca a entrada principal de longe
  for (const x of [-2.6, 2.6]) p.caixa(.5, 4.15, .9, mat.estrutura, x, 1.5, z0 + .45, OPC.casco);
  p.caixa(5.7, .62, .9, mat.estrutura, 0, 3.55, z0 + .45, OPC.casco);
  p.forma(geoPlano(4.9, .46), materialTexto("CATRACA INTELIGENTE  ·  BLOCO A", { tamanho: 76 }), matriz(0, 3.55, z0 + .91), OPC.mobilia);
  p.caixa(4.4, .16, 2.2, mat.estrutura, 0, 2.75, z0 + 1.0, OPC.casco);             // marquise
  for (const x of [-1.9, 1.9]) p.caixa(.16, 3.1, .16, mat.estrutura, x, 1.15, z0 + 1.95, OPC.casco);
  // patamar no nível do térreo e dois degraus até a praça (y = -.57)
  p.caixa(5.8, .57, 1.3, mat.laje, 0, -.285, z0 + .65, OPC.casco);
  p.caixa(4.6, .38, .45, mat.laje, 0, -.38, z0 + 1.52, OPC.casco);
  p.caixa(4.6, .19, .45, mat.laje, 0, -.475, z0 + 1.97, OPC.casco);
  // rampa acessível (~9%) à direita da escada, com corrimão dos dois lados
  const comp = 6.2, queda = .57, ang = Math.atan2(queda, comp), inclinado = Math.hypot(comp, queda);
  const rampa = (w, h, material, dz, dy) => p.forma(geoCaixa(inclinado, h, w), material,
    new THREE.Matrix4().makeRotationZ(-ang).setPosition(2.9 + comp / 2, -queda / 2 + dy, z0 + .65 + dz), OPC.casco);
  rampa(1.3, .12, mat.laje, 0, -.06);
  for (const dz of [-.62, .62]) {
    rampa(.05, .05, mat.metal, dz, .86);                                                   // corrimão
    for (const t of [0, .5, 1]) p.caixa(.05, .86, .05, mat.metal, 2.9 + comp * t, -queda * t + .43, z0 + .65 + dz, OPC.mobilia);
  }
  // placa de acessibilidade no pé da rampa
  p.caixa(.06, 1.5, .06, mat.metal, 2.9 + comp + .5, -.57 + .75, z0 + 1.55, OPC.casco);
  p.forma(geoPlano(.55, .55), materialTexto("♿", { largura: 256, altura: 256, tamanho: 190 }), matriz(2.9 + comp + .5, -.57 + 1.35, z0 + 1.59), OPC.mobilia);
  // porta dupla de vidro com caixilho
  p.caixa(2.2, .12, .12, mat.estrutura, 0, 2.36, D / 2 + .04, OPC.casco);
  for (const x of [-1.05, 0, 1.05]) p.caixa(.08, 2.3, .12, mat.estrutura, x, 1.15, D / 2 + .04, OPC.casco);
  for (const x of [-.52, .52]) {
    p.caixa(.95, 2.2, .04, mat.vidro, x, 1.15, D / 2 + .04, OPC.translucido);
    p.caixa(.04, .5, .06, mat.metal, x + (x < 0 ? .38 : -.38), 1.1, D / 2 + .1, OPC.mobilia);   // puxadores
  }
  p.caixa(4.0, .03, .16, mat.luzTeto, 0, 2.655, D / 2 + 1.0, OPC.mobilia);           // luz sob a marquise
  p.caixa(4.4, .2, .04, mat.faixa, 0, 2.75, D / 2 + 2.1, OPC.casco);                 // testeira azul da marquise
  for (const x of [-3.5]) {                                                          // vaso grande ao lado da escada (a rampa ocupa o outro lado)
    if (desenharModelo(p, "vaso", { x, z: D / 2 + 1.05, altura: 1.6 }, OPC.casco)) continue;
    p.caixa(.7, .62, .7, mat.vaso, x, .31, D / 2 + 1.05, OPC.casco);
    p.forma(geo.folhagemVaso, mat.planta, new THREE.Matrix4().makeScale(1.4, 1.6, 1.4).setPosition(x, -.45, D / 2 + 1.05), OPC.mobilia);
  }
}

// ---------- sala ----------
function criarSala(pred, fl, sala, { cx, cz, rot }, lotes) {
  const base = matrizPosRot(cx, cz, rot);
  const parede = new Pincel(lotes.paredes, base);
  const w = (x, y, z, ww, hh, dd) => parede.caixa(ww, hh, dd, mat.parede, x, y, z, OPC.translucido);
  const e = .1, porta = 1.1, trecho = (SALA_L - porta) / 2;
  w(-SALA_L / 2 + e / 2, WH / 2, 0, e, WH, SALA_P);
  w(SALA_L / 2 - e / 2, WH / 2, 0, e, WH, SALA_P);
  w(0, WH / 2, -SALA_P / 2 + e / 2, SALA_L, WH, e);
  w(-(porta / 2 + trecho / 2), WH / 2, SALA_P / 2 - e / 2, trecho, WH, e);
  w(porta / 2 + trecho / 2, WH / 2, SALA_P / 2 - e / 2, trecho, WH, e);
  w(0, WH - .45, SALA_P / 2 - e / 2, porta, .9, e);
  const teto = new Pincel(lotes.luzes, base);
  for (const z of [-.8, .8]) teto.caixa(1.5, .05, .32, mat.luzTeto, 0, WH - .05, z, OPC.translucido);   // luminárias da sala
  lotes.paredes.add(geoArestas(SALA_L, WH, SALA_P), matAresta(pred.corDe(sala.modulo)),
    matriz(0, WH / 2, 0).premultiply(base), OPC.translucido);                        // contorno colorido do módulo

  mobiliar(new Pincel(lotes.mobilia, base), sala.tipo, SALA_L, SALA_P);

  const tile = new THREE.Mesh(geoCaixa(SALA_L, T, SALA_P), matStatus.livre);        // piso (cor = status)
  tile.position.set(cx, T / 2, cz); tile.receiveShadow = true; fl.grp.add(tile);

  const volMat = new THREE.MeshBasicMaterial({ color: 0x9fe0b4, transparent: true, opacity: .13, depthWrite: false });
  const vol = new THREE.Mesh(geoCaixa(SALA_L - .1, WH - .06, SALA_P - .1), volMat); // volume translúcido (cor = status, clicável)
  vol.position.set(cx, WH / 2, cz); fl.paredes.add(vol);

  // anel de seleção: aparece em volta do piso e deixa a cor de status visível por dentro
  const anel = new THREE.Mesh(geoCaixa(SALA_L + .3, .14, SALA_P + .3), matSelecao);
  anel.position.set(cx, .0, cz); anel.visible = false; fl.grp.add(anel);

  // rótulo = <button>: clicável, focável por teclado e com nome para leitor de tela (texto definido em atualizarSalas)
  const div = document.createElement("button"); div.type = "button"; div.className = "lbl livre"; div.dataset.sala = sala.id;
  div.style.setProperty("--modulo", `#${new THREE.Color(pred.corDe(sala.modulo)).getHexString()}`);
  const lab = new CSS2DObject(div); lab.position.set(cx, 2.5, cz); fl.grp.add(lab);

  const r = { s: sala, fl, base, rot, centro: new THREE.Vector3(cx, fl.grp.position.y, cz), tile, vol, volMat, anel, div, lab,
              rotulo: "", classe: "", status: "", prof: null, pulsoAte: 0 };
  vol.userData.sala = r;
  pred.pickSalas.push(vol); pred.salas.push(r); fl.salas.push(r);
}

// ---------- andar ----------
function criarAndar(pred, idx, andar, salas, { W, D, colunas }) {
  const grp = new THREE.Group(); grp.position.y = idx * FH;
  const fach = new THREE.Group(), paredes = new THREE.Group();   // estes dois "baixam" no corte por andar
  grp.add(fach, paredes);
  const luzes = new THREE.Group();                               // luminárias do teto: somem no corte (não ficam flutuando)
  grp.add(luzes);
  const fl = { idx, andar, grp, fach, paredes, luzes, salas: [], esc: 1, escAlvo: 1 };

  const lotes = { casco: new Lote(), mobilia: new Lote(OPC.casco),   // móveis: projetam e recebem sombra
                   fachada: new Lote(), paredes: new Lote(), luzes: new Lote() };
  const p = new Pincel(lotes.casco);
  p.caixa(W, .3, D, mat.laje, 0, -.15, 0, OPC.casco);                                            // laje
  p.caixa(W + .46, .22, D + .46, mat.friso, 0, -.08, 0, OPC.casco);                               // friso: marca cada pavimento por fora
  p.caixa(W + .48, .05, D + .48, mat.faixa, 0, -.215, 0, OPC.casco);                              // filete azul de identidade sob o friso
  lotes.paredes.add(geoArestas(W, .3, D), matAresta(0x9fb3cf), matriz(0, -.15, 0), OPC.translucido);   // contorno da laje (lê o andar no translúcido)
  // número do andar na quina da fachada (visível de quem chega pela frente/direita)
  p.forma(geoPlano(1.1, .55), materialTexto(`${andar}º`, { largura: 256, altura: 128, tamanho: 92, fundo: "#2f3746" }),
          new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(W / 2 + .19, WH * .72, D / 2 - .55), OPC.mobilia);
  p.caixa(W - 2 * PAD, .05, COR, mat.corredor, 0, .025, 0, OPC.mobilia);                          // piso do corredor
  p.caixa(1.0, 2.0, 1.4, mat.elev, -W / 2 + PAD + .6, 1.0, 0, OPC.casco);                         // elevador
  p.caixa(.05, 1.5, .8, mat.elevLuz, -W / 2 + PAD + 1.13, .9, 0, OPC.mobilia);
  for (const lado of [-1, 1]) {                                                                    // vasos
    const x = W / 2 - PAD - .6;
    if (desenharModelo(p, "vaso", { x, z: lado * .75, altura: 1.25, rot: lado }, OPC.mobilia)) continue;
    p.caixa(.42, .5, .42, mat.vaso, x, .25, lado * .8, OPC.mobilia);
    p.forma(geo.folhagemVaso, mat.planta, matriz(x, 0, lado * .8), OPC.mobilia);
  }
  desenharModelo(p, "lixeira", { x: -W / 2 + PAD + 1.6, z: .75, altura: .7 }, OPC.mobilia);           // lixeira perto do elevador
  desenharModelo(p, "banco", { x: W / 2 - PAD - 2.2, z: -.82, largura: 1.3 }, OPC.mobilia);          // banco de espera no corredor
  if (idx === 0) entrada(p, D);
  fachada(lotes.fachada, W, D, idx === 0);
  const teto = new Pincel(lotes.luzes);                                                          // luminárias do corredor
  for (let x = -W / 2 + PAD + 2.2; x < W / 2 - PAD - 1; x += 2.2) teto.caixa(.95, .05, .3, mat.luzTeto, x, WH - .05, 0, OPC.translucido);

  salas.forEach((sala, i) => {                // ordem no corredor: pares/ímpares em lados opostos
    const frente = i % 2 === 0;
    criarSala(pred, fl, sala, {
      cx: -(colunas * RW) / 2 + RW / 2 + Math.floor(i / 2) * RW,
      cz: (frente ? -1 : 1) * (COR / 2 + RD / 2),
      rot: frente ? 0 : Math.PI,
    }, lotes);
  });

  lotes.casco.construir(grp); lotes.mobilia.construir(grp); lotes.luzes.construir(luzes);
  lotes.fachada.construir(fach); lotes.paredes.construir(paredes);

  const hit = new THREE.Mesh(geoCaixa(W, WH, D), mat.oculto);   // alvo de clique na visão "por fora"
  hit.position.y = WH / 2; hit.userData.piso = fl; grp.add(hit); pred.pickPredio.push(hit);

  const quantidade = Math.max(2, Math.min(5, Math.round(W / 5)));   // gente no corredor
  for (let k = 0; k < quantidade; k++) {
    const pessoa = criarPessoa(pred.andarilhos.length * 2 + k, { mochila: k % 2 === 0 });
    Object.assign(pessoa, {
      fl, dir: k % 2 ? 1 : -1, min: -W / 2 + PAD + 2.0, max: W / 2 - PAD - 1.2, vel: .55 + ((k * 13) % 5) * .12,
      x: -W / 2 + 3 + ((k * 37 + idx * 11 + 5) % Math.max(2, Math.round(W - 6))),
    });
    pessoa.g.traverse((o) => { o.castShadow = false; });   // anda pelo corredor: fora da sombra estática
    grp.add(pessoa.g); pred.andarilhos.push(pessoa);
  }
  pred.raiz.add(grp);
  return fl;
}

function criarTelhado(W, D, H, colunas) {
  const grp = new THREE.Group(); grp.position.y = H;
  const lote = new Lote(), p = new Pincel(lote), c = OPC.casco;
  const Wt = W + .7, Dt = D + .7;
  p.caixa(Wt, .3, Dt, mat.telhado, 0, -.15, 0, c);
  p.caixa(Wt, .6, .2, mat.fachada, 0, .3, Dt / 2 - .1, c); p.caixa(Wt, .6, .2, mat.fachada, 0, .3, -Dt / 2 + .1, c);   // platibanda
  p.caixa(.2, .6, Dt, mat.fachada, Wt / 2 - .1, .3, 0, c); p.caixa(.2, .6, Dt, mat.fachada, -Wt / 2 + .1, .3, 0, c);
  for (let i = 0; i < Math.min(3, colunas); i++) {                                                                   // condensadores
    p.caixa(1.4, .8, 1.0, mat.elev, -W / 2 + 2.5 + i * 3.2, .4, -1.2, c);
    p.caixa(.8, .12, .8, mat.estrutura, -W / 2 + 2.5 + i * 3.2, .86, -1.2, c);
  }
  p.forma(geo.tanque, mat.fachada, matriz(W / 2 - 2, .65, 1.3), c);                                                   // caixa d'água
  // painéis solares inclinados para o sol, em fileiras na metade da frente do telhado
  const inclinacao = new THREE.Matrix4().makeRotationX(-.35);
  for (let x = -W / 2 + 1.6; x < W / 2 - 3.5; x += 1.9) {
    for (const z of [1.4, 3.0]) {
      p.forma(geoCaixa(1.7, .05, 1.1), mat.solar, inclinacao.clone().setPosition(x, .55, z), c);
      p.caixa(.05, .45, .05, mat.metal, x, .22, z + .3, c);
    }
  }
  // guarda-corpo sobre a platibanda, claraboia, casa de máquinas e antena com luz de sinalização
  for (const s of [-1, 1]) {
    p.caixa(Wt, .04, .04, mat.metal, 0, 1.05, s * (Dt / 2 - .1), c);
    p.caixa(.04, .04, Dt, mat.metal, s * (Wt / 2 - .1), 1.05, 0, c);
  }
  for (let x = -Wt / 2 + .1; x <= Wt / 2; x += 1.6) for (const s of [-1, 1]) p.caixa(.04, .45, .04, mat.metal, x, .82, s * (Dt / 2 - .1), c);
  p.caixa(2.6, .3, 1.5, mat.estrutura, 0, .15, -.4, c);
  p.caixa(2.4, .22, 1.3, mat.vidro, 0, .41, -.4, OPC.translucido);
  p.caixa(1.8, 1.5, 1.6, mat.fachada, -W / 2 + 1.6, .75, -D / 2 + 1.5, c);
  p.caixa(.6, 1.0, .05, mat.estrutura, -W / 2 + 1.6, .55, -D / 2 + 2.32, c);
  p.forma(geo.antena, mat.metal, matriz(-W / 2 + 1.6, 1.5, -D / 2 + 1.5), c);
  p.forma(geo.bolinha, mat.antena, matriz(-W / 2 + 1.6, 4.55, -D / 2 + 1.5), OPC.mobilia);
  lote.construir(grp);
  return grp;
}

function criarEntorno(W, D) {
  const grp = new THREE.Group(), lote = new Lote(), p = new Pincel(lote), chao = OPC.mobilia;
  const animados = detalharEntorno(p, grp, W, D);   // portão com catracas, rua, carros, estacionamento, nuvens…
  p.caixa(W + 9, .06, D + 9, mat.praca, 0, -.6, 0, chao);                                   // praça
  p.caixa(3.4, .07, 30, mat.caminho, 0, -.6, D / 2 + 4.5 + 15, chao);                        // caminho até a entrada
  for (const a of [-1, 1]) for (const b of [-1, 1]) {                                        // postes
    const m = matriz(a * (W / 2 + 3.2), -.6, b * (D / 2 + 3.2));
    p.forma(geo.poste, mat.poste, m, OPC.casco); p.forma(geo.lampada, mat.luz, m, chao);
    pocaDeLuz(p, a * (W / 2 + 3.2), -.565, b * (D / 2 + 3.2), 3);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), esc = new THREE.Vector3();
  const eixoY = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 44; i++) {                                                             // árvores (posição determinística)
    const ang = i * 2.399, k = 3 + ((i * 7) % 9), tam = .8 + ((i * 13) % 7) / 10;
    pos.set(Math.cos(ang) * (W / 2 + 5 + k), -.62, Math.sin(ang) * (D / 2 + 5 + k));
    if (!animados.zonaLivre(pos.x, pos.z)) continue;                                         // não bloqueia caminho, estacionamento e rua
    // modelo pronto (Kenney): pinheiros um pouco mais altos que as frondosas
    const nome = ARVORES[(i * 5) % ARVORES.length];
    sombraContato(p, pos.x, -.6, pos.z, (nome.startsWith("pinheiro") ? 2.2 : 2.9) * tam);
    if (desenharModelo(p, nome, { x: pos.x, y: pos.y, z: pos.z, rot: i * 1.3, altura: (nome.startsWith("pinheiro") ? 4.6 : 3.7) * tam }, OPC.casco)) continue;
    m.compose(pos, q.setFromAxisAngle(eixoY, i * 1.3), esc.setScalar(tam));
    const folha = mat.folhas[i % mat.folhas.length];
    if (i % 3 === 0) {                                                                        // conífera
      p.forma(geo.tronco, mat.tronco, m, OPC.casco);
      p.forma(geo.copaBaixa, folha, m, OPC.casco);
      p.forma(geo.copaAlta, folha, m, OPC.casco);
    } else {                                                                                  // frondosa
      p.forma(geo.troncoAlto, mat.tronco, m, OPC.casco);
      p.forma(geo.copaRedonda, folha, m, OPC.casco);
      p.forma(geo.copaTopo, folha, m, OPC.casco);
    }
  }
  // arbustos contornando o prédio (deixando livre a entrada)
  let n = 0;
  for (const lado of [-1, 1]) {
    for (let x = -W / 2 + .8; x <= W / 2 - .8; x += 1.6) {
      if (lado > 0 && (Math.abs(x) < 3.2 || (x > 2.4 && x < 10.2))) continue;   // livre: escada e rampa
      const nomeArbusto = n % 3 === 0 ? "arbustoDetalhado" : "arbusto";
      if (desenharModelo(p, nomeArbusto, { x, y: -.6, z: lado * (D / 2 + 1.6), rot: n * 1.7, largura: 1.15 + (n++ % 3) * .15 }, OPC.mobilia)) continue;
      p.forma(geo.arbusto, mat.folhas[n++ % mat.folhas.length], matriz(x, -.6, lado * (D / 2 + 1.6)), OPC.mobilia);
    }
  }
  sombraContato(p, 0, -.565, 0, W + 4, D + 4);                                              // base do prédio "assentada" na praça
  // bancos de praça ao longo do caminho
  for (const lado of [-1, 1]) {
    for (const z of [D / 2 + 6, D / 2 + 11]) {
      const x = lado * 2.6;
      sombraContato(p, x, -.56, z, 1.0, 2.2);
      p.caixa(.5, .06, 1.6, mat.madeira, x, -.15, z, OPC.casco);                              // assento
      p.caixa(.08, .45, 1.6, mat.madeira, x + lado * .24, .05, z, OPC.casco);                 // encosto
      for (const dz of [-.65, .65]) p.caixa(.45, .42, .06, mat.estrutura, x, -.39, z + dz, OPC.casco);
    }
  }
  lote.construir(grp);
  return { grp, animados };
}

// ---------- API ----------
/**
 * Constrói o prédio para uma lista de salas normalizadas (ver normalizarSalas).
 * @returns resultado com grupos para a cena e as listas usadas na interação.
 */
export function criarPredio(salas) {
  // Todos os andares de ponta a ponta, mesmo os que ficaram sem salas: o prédio nunca "encolhe" no meio
  const usados = salas.map((s) => s.andar);
  const andares = usados.length ? Array.from({ length: Math.max(...usados) - Math.min(...usados) + 1 }, (_, i) => Math.min(...usados) + i) : [];
  const modulos = [...new Set(salas.map((s) => s.modulo))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  const porAndar = new Map(andares.map((a) => [a, salas.filter((s) => s.andar === a).sort(porNumero)]));

  const maiorAndar = Math.max(0, ...[...porAndar.values()].map((l) => l.length));
  const colunas = Math.max(3, Math.ceil(maiorAndar / 2));
  const W = colunas * RW + 2 * PAD, D = 2 * RD + COR + 2 * PAD, H = Math.max(1, andares.length) * FH;

  const entorno = criarEntorno(W, D);
  const pred = {
    raiz: new THREE.Group(), entorno: entorno.grp, animados: entorno.animados, pisos: [], salas: [], pickSalas: [], pickPredio: [], andarilhos: [],
    andares, modulos, corDe: (m) => CORES_MODULO[modulos.indexOf(m) % CORES_MODULO.length],
    medidas: { W, D, H }, colunas, telhado: null, placa: null,
  };

  const fundacao = new Lote();
  new Pincel(fundacao).caixa(W + 1.0, .5, D + 1.0, mat.fundacao, 0, -.37, 0, OPC.casco);
  fundacao.construir(pred.raiz);

  andares.forEach((andar, idx) => pred.pisos.push(criarAndar(pred, idx, andar, porAndar.get(andar), { W, D, colunas })));

  pred.telhado = criarTelhado(W, D, H, colunas);
  pred.raiz.add(pred.telhado);

  const div = document.createElement("div"); div.className = "placa"; div.textContent = "🏫 Catraca Inteligente — Faculdade";
  pred.placa = new CSS2DObject(div); pred.placa.position.set(0, 3.7, D / 2 + 1.0); pred.raiz.add(pred.placa);
  return pred;
}

/** Libera o que é exclusivo desta construção (geometrias fundidas, materiais de volume, rótulos). */
export function descartarPredio(pred) {
  for (const grupo of [pred.raiz, pred.entorno]) grupo.traverse((o) => { if (o.userData.fundida) o.geometry.dispose(); });
  pred.salas.forEach((r) => { r.div.remove(); r.volMat.dispose(); });
  pred.placa.element.remove();
}
