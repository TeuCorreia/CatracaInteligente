// ============================================================
// ALUNOS — cadastro, listagem, edição e remoção de alunos
// ============================================================
import { camposParaDesvincular } from "./academico.js";
import { escutarCadastro } from "./cadastro-facial.js";

import { db } from "./firebase-config.js";
import {
  ref,
  push,
  update,
  get,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

export function criarAluno({ nome, matricula, faceDescriptor = null }) {
  validarAluno({ nome, matricula });
  const id = push(ref(db, "alunos")).key;
  return update(ref(db), {
    [`alunos/${id}`]: { nome: nome.trim(), matricula: String(matricula).trim(), ativo: true },
    [`faciais_alunos/${id}`]: Array.isArray(faceDescriptor) ? faceDescriptor : null,
  });
}

export const escutarAlunos = (callback, comFace) => escutarCadastro("alunos", "faciais_alunos", callback, comFace);

export function atualizarAluno(alunoId, dadosNovos) {
  validarAluno(dadosNovos);
  const payload = {
    [`alunos/${alunoId}/nome`]: dadosNovos.nome.trim(),
    [`alunos/${alunoId}/matricula`]: String(dadosNovos.matricula).trim(),
    [`alunos/${alunoId}/ativo`]: Boolean(dadosNovos.ativo),
  };
  if (Object.prototype.hasOwnProperty.call(dadosNovos, "faceDescriptor")) {
    payload[`faciais_alunos/${alunoId}`] = Array.isArray(dadosNovos.faceDescriptor) ? dadosNovos.faceDescriptor : null;
    payload[`alunos/${alunoId}/faceDescriptor`] = null;
  }
  return update(ref(db), payload);
}

export async function removerAluno(alunoId) {
  const vinculos = await camposParaDesvincular(alunoId);
  return update(ref(db), { ...vinculos, [`alunos/${alunoId}`]: null, [`faciais_alunos/${alunoId}`]: null });
}

export async function matriculaExiste(matricula, ignorarId = null) {
  const snap = await get(ref(db, "alunos"));
  if (!snap.exists()) return false;
  let existe = false;
  snap.forEach((item) => {
    if (String(item.val().matricula) === String(matricula) && item.key !== ignorarId) {
      existe = true;
    }
  });
  return existe;
}

function validarAluno(dados) {
  if (!String(dados.nome ?? "").trim()) {
    throw new Error("Preencha o nome do aluno.");
  }
  if (!/^[0-9]+$/.test(String(dados.matricula ?? "").trim())) {
    throw new Error("A matrícula deve conter apenas números.");
  }
}
