import { ref, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { db } from "./firebase-config.js";

export function escutarCadastro(raiz, raizFacial, callback, comFace = false) {
  let cadastro;
  let faciais = comFace ? undefined : {};
  const render = () => {
    if (cadastro && faciais) {
      callback(Object.entries(cadastro).map(([id, dados]) => ({
        ...dados, id, ...(comFace && { faceDescriptor: faciais[id] ?? dados.faceDescriptor }),
      })));
    }
  };
  const pararCadastro = onValue(ref(db, raiz), (snap) => {
    cadastro = snap.val() || {};
    render();
  });
  const pararFaciais = comFace && onValue(ref(db, raizFacial), (snap) => {
    faciais = snap.val() || {};
    render();
  });
  return () => { pararCadastro(); if (pararFaciais) pararFaciais(); };
}
