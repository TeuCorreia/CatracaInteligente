// ============================================================
// PRÉDIO 3D — organização das etiquetas das salas na tela
//
// Cada sala tem uma etiqueta HTML (<button class="lbl">) posicionada pelo CSS2DRenderer.
// Aqui decidimos, a partir da projeção na tela, quais aparecem:
//   1. prioridade: selecionada > "sua aula" (professor) > sob o mouse > ocupada > outro horário > livre,
//      e as mais perto da câmera primeiro;
//   2. de longe a etiqueta vira só o número ("longe"); muito longe, só as importantes ficam;
//   3. etiquetas que se sobreporiam a uma de maior prioridade somem ("oculta").
// A selecionada e a "sua aula" NUNCA somem. Escondemos com classe (opacidade), não com display/visible,
// porque o CSS2DRenderer reescreve o display a cada quadro.
// ============================================================
import * as THREE from "three";

const v = new THREE.Vector3();
const PRIORIDADE = { ocupada: 30, parcial: 20, livre: 10 };
const LONGE = 46, MUITO_LONGE = 92;   // distância da câmera (unidades da cena)

/** Tamanho aproximado na tela (px): evita ler o layout a cada quadro. */
function tamanho(r, compacta) {
  const n = String(r.s.numero).length;
  return compacta ? [20 + n * 9, 26] : [Math.max(92, 34 + n * 9 + 40), 42];
}

function aplicar(r, extra) {
  if (r.extra === extra) return;
  r.extra = extra;
  r.div.className = r.classe + extra;
}

/**
 * Reorganiza as etiquetas. `selecionada`/`hover`: ids de sala. Chame quando a câmera, o modo ou o estado mudarem.
 */
export function organizarRotulos(salas, camera, { selecionada, hover, largura, altura }) {
  const itens = [];
  for (const r of salas) {
    if (!r.lab.visible || !r.fl.grp.visible) { aplicar(r, ""); continue; }
    r.lab.getWorldPosition(v);
    const dist = v.distanceTo(camera.position);
    v.project(camera);
    if (v.z > 1 || v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2) { aplicar(r, ""); continue; }   // fora da tela
    const sel = r.s.id === selecionada, hov = r.s.id === hover, fixa = sel || r.minha;
    itens.push({
      r, sel, hov, fixa, dist,
      x: (v.x * .5 + .5) * largura, y: (-v.y * .5 + .5) * altura,
      pri: (sel ? 1e5 : 0) + (r.minha ? 5e4 : 0) + (hov ? 2e4 : 0) + (PRIORIDADE[r.status] ?? 0) * 10 - (r.apagada ? 500 : 0) - dist,
    });
  }
  itens.sort((a, b) => b.pri - a.pri);

  const ocupados = [];
  for (const it of itens) {
    const importante = it.fixa || it.hov;
    const longe = !importante && it.dist > LONGE;
    if (!importante && it.dist > MUITO_LONGE) { aplicar(it.r, " oculta"); continue; }
    const [w, h] = tamanho(it.r, longe || it.r.classe.includes(" mini"));
    const caixa = [it.x - w / 2 - 3, it.y - h / 2 - 3, it.x + w / 2 + 3, it.y + h / 2 + 3];
    const bate = ocupados.some((o) => caixa[0] < o[2] && caixa[2] > o[0] && caixa[1] < o[3] && caixa[3] > o[1]);
    if (bate && !importante) { aplicar(it.r, " oculta"); continue; }
    ocupados.push(caixa);
    aplicar(it.r, (longe ? " longe" : "") + (it.hov ? " hover" : ""));
  }
}
