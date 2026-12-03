// ============================================================
// SESSÕES DA CATRACA NO REALTIME DATABASE
// ============================================================
// Alternativa ao Upstash Redis quando as variáveis UPSTASH_* não
// estão configuradas. Usa o mesmo Firebase Admin já necessário
// para alunos, turmas e logs, então a Vercel não precisa de outro
// serviço para a catraca funcionar.
// ============================================================

export function criarSessoesFirebase({ db, namespace, agora = Date.now }) {
  const seguro = String(namespace).replace(/[.#$\[\]/]/g, "_");
  const raiz = `catraca_sessoes/${seguro}`;
  const refSessao = db.ref(`${raiz}/sessao`);
  const refQuadro = db.ref(`${raiz}/quadro`);

  async function ler() {
    const sessao = (await refSessao.get()).val();
    return sessao?.expira > agora() ? sessao : null;
  }

  return {
    ler,

    async criar(sessao) {
      await refQuadro.remove();
      await refSessao.set(sessao);
    },

    async lerQuadro(sessao) {
      const quadro = (await refQuadro.get()).val();
      if (!quadro || quadro.expira <= agora()) return null;
      const prefixo = `${sessao.id}:${sessao.seq}:`;
      if (typeof quadro.valor !== "string" || !quadro.valor.startsWith(prefixo)) return null;
      return Buffer.from(quadro.valor.slice(prefixo.length), "base64");
    },

    async alterar(id, operacao) {
      let resultado;
      let previa;
      let seq;
      let salvar = false;

      // A primeira chamada da transação pode receber `null` antes de o SDK
      // consultar o servidor. Usamos uma leitura recente como base; se o
      // valor do servidor tiver mudado, a transação refaz a operação com o
      // valor real. Assim o compare-and-set continua atômico.
      const inicial = (await refSessao.get()).val();

      const transacao = await refSessao.transaction((atual) => {
        resultado = undefined;
        previa = undefined;
        seq = undefined;
        salvar = false;

        const base = atual ?? inicial;
        if (base?.id !== id || base.expira <= agora()) {
          resultado = null;
          return; // aborta: sessão inexistente ou expirada
        }

        const sessao = structuredClone(base);
        const { valor, salvar: gravar, previa: quadro } = operacao(sessao);
        resultado = valor;
        salvar = !!gravar;
        previa = quadro;
        if (!salvar) return; // aborta: operação só de leitura

        seq = sessao.seq;
        return sessao;
      });

      if (!transacao.committed) return resultado === undefined ? null : resultado;

      if (salvar) {
        if (previa === null) await refQuadro.remove();
        else if (previa) {
          await refQuadro.set({
            expira: agora() + 2000,
            valor: `${id}:${seq}:${previa.toString("base64")}`,
          });
        }
      }
      return resultado;
    },
  };
}
