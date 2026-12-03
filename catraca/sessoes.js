const ATUALIZAR = `
local atual = redis.call('GET', KEYS[1])
if ARGV[1] == '' then
  if atual then return 0 end
elseif atual ~= ARGV[1] then
  return 0
end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
if ARGV[4] == 'salvar' then
  redis.call('SET', KEYS[2], ARGV[5], 'PX', 2000)
elseif ARGV[4] == 'limpar' then
  redis.call('DEL', KEYS[2])
end
return 1
`;

const NOVA = `
redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
redis.call('DEL', KEYS[2])
return 1
`;

export function criarSessoes({ url, token, namespace, enviar = fetch, agora = Date.now }) {
  if (new URL(url).protocol !== "https:" || !token) throw new Error("Configure o Redis HTTPS.");
  const chave = `catraca:{${namespace}}:sessao`;
  const quadro = `catraca:{${namespace}}:quadro`;
  const chaves = [2, chave, quadro];

  async function redis(...comando) {
    const resposta = await enviar(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(comando),
      signal: AbortSignal.timeout(3000),
    });
    if (!resposta.ok) throw new Error(`Redis respondeu HTTP ${resposta.status}.`);
    const retorno = await resposta.json();
    if (retorno.error || !Object.hasOwn(retorno, "result")) throw new Error("Falha no comando Redis.");
    return retorno.result;
  }

  async function ler() {
    const bruto = await redis("GET", chave);
    const sessao = bruto && JSON.parse(bruto);
    return sessao?.expira > agora() ? sessao : null;
  }

  return {
    ler,
    criar: (sessao) => redis("EVAL", NOVA, ...chaves, JSON.stringify(sessao), sessao.expira - agora()),
    async lerQuadro(sessao) {
      const valor = await redis("GET", quadro);
      const prefixo = `${sessao.id}:${sessao.seq}:`;
      return valor?.startsWith(prefixo) ? Buffer.from(valor.slice(prefixo.length), "base64") : null;
    },
    async alterar(id, operacao) {
      for (let tentativa = 0; tentativa < 8; tentativa++) {
        const bruto = await redis("GET", chave);
        const sessao = bruto && JSON.parse(bruto);
        if (sessao?.id !== id || sessao.expira <= agora()) return null;
        const { valor, salvar, previa } = operacao(sessao);
        if (!salvar) return valor;
        const ttl = sessao.expira - agora();
        if (ttl <= 0) return null;
        const acao = previa === null ? "limpar" : previa ? "salvar" : "";
        const atualizado = await redis("EVAL", ATUALIZAR, ...chaves, bruto, JSON.stringify(sessao), ttl,
          acao, previa ? `${id}:${sessao.seq}:${previa.toString("base64")}` : "");
        if (atualizado === 1) return valor;
      }
      throw new Error("Sessão ocupada. Tente novamente.");
    },
  };
}

