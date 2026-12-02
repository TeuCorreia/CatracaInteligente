import { auth, db } from "./firebase-config.js";
import { signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

export async function obterPerfil(conta) {
  const perfil = (await get(ref(db, `perfis/${conta.uid}`))).val();
  if (!["admin", "professor", "aluno"].includes(perfil?.papel)) {
    throw new Error("Esta conta ainda não tem um perfil cadastrado no Firebase.");
  }
  if (perfil.papel === "aluno") {
    if (!perfil.alunoId) throw new Error("Esta conta ainda não está vinculada a uma matrícula.");
    const aluno = (await get(ref(db, `alunos/${perfil.alunoId}`))).val();
    if (aluno?.ativo !== true) throw new Error("Matrícula inativa ou indisponível.");
    return { ...perfil, nome: aluno.nome, matricula: String(aluno.matricula), usuario: conta.email, uid: conta.uid };
  }
  return { ...perfil, nome: perfil.nome || conta.email, usuario: conta.email, uid: conta.uid };
}

export async function entrarPeloCadastro(email, senha) {
  const { user } = await signInWithEmailAndPassword(auth, email.trim(), senha);
  try {
    return await obterPerfil(user);
  } catch (erro) {
    await signOut(auth);
    throw erro;
  }
}

export function sairDaConta() {
  return signOut(auth);
}
