import { readFile } from "node:fs/promises";
import { cert, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

const credencial = "C:/Users/Davis/Downloads/catraca inteligente/CatracaInteligente-Portatil/CatracaInteligente-Portatil/.catraca-local/firebase-admin.json";
const conta = JSON.parse(await readFile(credencial, "utf8"));
const app = initializeApp({ credential: cert(conta), databaseURL: "https://catraca-inteligente-b90fe-default-rtdb.firebaseio.com" });
const db = getDatabase(app);
const ref = db.ref("catraca_sessoes/_debug_tx/sessao");
await ref.set({ id: "abc", n: 0 });

const chamadas = [];
const resultado = await ref.transaction((atual) => {
  chamadas.push(atual);
  if (!atual) return; // como no nosso código
  atual.n++;
  return atual;
}, undefined, false);
console.log(JSON.stringify({ chamadas, committed: resultado.committed, valor: resultado.snapshot.val() }));

const depois = await ref.get();
console.log("depois:", JSON.stringify(depois.val()));
await db.ref("catraca_sessoes/_debug_tx").remove();
process.exit(0);
