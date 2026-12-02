// O cache só controla a navegação. As regras do Firebase autorizam as operações.
(function () {
  const KEY = "catraca_perfil_firebase";
  const tag = document.currentScript;
  const protegida = tag && !tag.hasAttribute("data-livre");
  const papeis = (tag?.dataset.papeis || "").split(",").filter(Boolean);
  let encerrando = false;
  const Sessao = {
    obter() {
      try { return JSON.parse(sessionStorage.getItem(KEY)); }
      catch { return null; }
    },
    definir(perfil) {
      if (perfil) sessionStorage.setItem(KEY, JSON.stringify(perfil));
      else sessionStorage.removeItem(KEY);
    },
    pode(papeis = []) {
      const perfil = this.obter();
      return !!perfil && (!papeis.length || papeis.includes(perfil.papel));
    },
    async sair() {
      if (encerrando) return;
      encerrando = true;
      try {
        const { sairDaConta } = await import("./identidade.js");
        await sairDaConta();
        this.definir(null);
        location.replace("login.html");
      } catch (erro) {
        encerrando = false;
        console.error(erro);
      }
    },
  };
  window.Sessao = Sessao;
  if (!protegida) return;
  const perfil = Sessao.obter();
  if (!perfil || !Sessao.pode(papeis)) {
    document.documentElement.hidden = true;
    location.replace(perfil ? "index.html?negado=1" : "login.html");
    return;
  }
  import("./firebase-config.js").then(async ({ auth }) => {
    await auth.authStateReady();
    if (!encerrando && auth.currentUser?.uid !== perfil.uid) {
      Sessao.definir(null);
      location.replace("login.html");
    }
  }).catch(console.error);
})();
