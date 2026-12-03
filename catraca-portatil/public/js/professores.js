// ============================================================
// PROFESSORES — cadastro, listagem, edição e remoção
// ============================================================

import { db } from "./firebase-config.js";
import { ref, push, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { escutarCadastro } from "./cadastro-facial.js";

export function criarProfessor({ nome, email, faceDescriptor = null }) {
  validarProfessor({ nome, email });
  const id = push(ref(db, "professores")).key;
  return update(ref(db), {
    [`professores/${id}`]: { nome: nome.trim(), email: email.trim() },
    [`faciais_professores/${id}`]: Array.isArray(faceDescriptor) ? faceDescriptor : null,
  });
}

export const escutarProfessores = (callback, comFace) => escutarCadastro("professores", "faciais_professores", callback, comFace);

export function atualizarProfessor(professorId, dadosNovos) {
  validarProfessor(dadosNovos);
  const payload = {
    [`professores/${professorId}/nome`]: dadosNovos.nome.trim(),
    [`professores/${professorId}/email`]: dadosNovos.email.trim(),
  };
  if (Object.prototype.hasOwnProperty.call(dadosNovos, "faceDescriptor")) {
    payload[`faciais_professores/${professorId}`] = Array.isArray(dadosNovos.faceDescriptor) ? dadosNovos.faceDescriptor : null;
    payload[`professores/${professorId}/faceDescriptor`] = null;
  }
  return update(ref(db), payload);
}

export function removerProfessor(professorId) {
  return update(ref(db), { [`professores/${professorId}`]: null, [`faciais_professores/${professorId}`]: null });
}

function validarProfessor(dados) {
  if (!String(dados.nome ?? "").trim()) throw new Error("Preencha o nome do professor.");
  if (!String(dados.email ?? "").trim()) throw new Error("Preencha o e-mail do professor.");
}
