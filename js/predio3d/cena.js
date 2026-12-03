// ============================================================
// PRÉDIO 3D — cena base: renderizador, câmera, luzes, céu, pós-processamento e tema
//
// Qualidade em três níveis (escolhida pelo aparelho e rebaixada sozinha se o FPS cair):
//   alta  → oclusão ambiental (GTAO), MSAA 4x no pós-processamento, sombra 4096
//   media → sem pós-processamento (antialias do próprio WebGL), sombra 2048, até 1.5x de pixels
//   baixa → sombra 1024, 1x de pixels
// A sombra do sol é ESTÁTICA (só é refeita quando algo parado muda: prédio, tema, corte, andares
// separados). Carros e pedestres não projetam sombra do sol; usam a sombra de contato (mancha suave).
// ============================================================
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mat } from "./recursos.js";

// Céu: zênite → meio → horizonte. O horizonte é a MESMA cor da névoa: chão e céu se fundem sem faixa.
const CEU = {
  claro:  { zenite: 0x4d84cc, meio: 0x92bce6, horizonte: 0xdde6ec },
  escuro: { zenite: 0x02040b, meio: 0x0b1430, horizonte: 0x1b2540 },
};
const NIVEIS = ["baixa", "media", "alta"];

/** Cúpula de céu presa à câmera, com degradê pela altura da direção de vista (não pela tela). */
function criarCupula() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { zenite: { value: new THREE.Color() }, meio: { value: new THREE.Color() }, horizonte: { value: new THREE.Color() } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 zenite; uniform vec3 meio; uniform vec3 horizonte; varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizonte, meio, smoothstep(0.0, 0.22, h));
        c = mix(c, zenite, smoothstep(0.22, 0.85, h));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const cupula = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), material);
  cupula.frustumCulled = false; cupula.renderOrder = -10; cupula.userData.semAO = true;
  return cupula;
}

/** GTAO que ignora o que é translúcido (paredes no modo translúcido, vidro, decalques) e o que é invisível. */
class GTAOSeletivo extends GTAOPass {
  overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      const m = o.material;
      if (o.isPoints || o.isLine || o.isSprite || (o.isMesh && m && (m.visible === false || (m.transparent && m.opacity < .9) || o.userData.semAO))) o.visible = false;
    });
  }
}

/** Nível inicial pelo aparelho: celular/tablet ou pouca CPU começam em "media". */
function nivelInicial() {
  const toque = matchMedia("(pointer: coarse)").matches;
  if (toque) return "media";
  if ((navigator.hardwareConcurrency ?? 8) <= 4) return "media";
  return "alta";
}

export function criarCena(contenedor, elementoRotulos) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;                               // sombra estática: refeita só quando pedida
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  contenedor.appendChild(renderer.domElement);
  if (new URLSearchParams(location.search).has("medir")) window.__r3 = renderer;   // diagnóstico: planta3d.html?medir
  const rotulos = new CSS2DRenderer({ element: elementoRotulos });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.3, 900);
  camera.position.set(40, 28, 46);

  const controles = new OrbitControls(camera, renderer.domElement);
  Object.assign(controles, {
    enableDamping: true, dampingFactor: 0.07, rotateSpeed: .75, zoomSpeed: .9, panSpeed: .8,
    minPolarAngle: .12, maxPolarAngle: 1.38,          // nunca abaixo do nível dos telhados vizinhos
    minDistance: 5, maxDistance: 140, autoRotateSpeed: 0.55, screenSpacePanning: false,
  });

  // reflexos: ambiente de estúdio pré-filtrado (vidro, metal e carros refletem de leve, sem custo por quadro)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const ambiente = pmrem.fromScene(new RoomEnvironment(renderer), .04).texture;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xdfeaff, 0x8f9a86, .55);
  const sol = new THREE.DirectionalLight(0xfff1dc, 2.6);
  sol.castShadow = true;
  Object.assign(sol.shadow.camera, { near: 1, far: 220 });
  sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.035;     // normalBias: sem "acne" nas faces chapadas dos modelos low-poly
  sol.shadow.radius = 3;
  scene.add(hemi, sol, sol.target);

  const cupula = criarCupula();
  scene.add(cupula);

  const chao = new THREE.Mesh(new THREE.CircleGeometry(420, 96), new THREE.MeshStandardMaterial({ color: 0xc9dcc4, roughness: 1 }));
  chao.rotation.x = -Math.PI / 2; chao.position.y = -0.62; chao.receiveShadow = true;
  scene.add(chao);

  // ---------- pós-processamento (só no nível "alta") ----------
  const alvoMSAA = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, alvoMSAA);
  const gtao = new GTAOSeletivo(scene, camera, 1, 1);
  gtao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.6, thickness: 1.4, scale: 1.15, samples: 12, distanceFallOff: 1 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
  gtao.blendIntensity = .85;
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(gtao);
  composer.addPass(new OutputPass());       // tone mapping e sRGB uma única vez (o renderer não aplica ao renderizar em alvo)

  let nivel = nivelInicial(), aoLigado = true, aoMudarNivel = () => {};
  function aplicarNivel() {
    const dpr = nivel === "alta" ? Math.min(devicePixelRatio, 2) : nivel === "media" ? Math.min(devicePixelRatio, 1.5) : 1;
    renderer.setPixelRatio(dpr);
    composer.setPixelRatio(dpr);
    const tamanho = nivel === "alta" ? 4096 : nivel === "media" ? 2048 : 1024;
    if (sol.shadow.mapSize.x !== tamanho) {
      sol.shadow.mapSize.setScalar(tamanho);
      sol.shadow.map?.dispose(); sol.shadow.map = null;              // recria o mapa no novo tamanho
    }
    redimensionar();
    renderer.shadowMap.needsUpdate = true;
    aoMudarNivel(nivel);
  }

  // ---------- deslocamento vertical da imagem (gaveta do celular) ----------
  let desloc = 0, deslocAlvo = 0;
  function aplicarDeslocamento() {
    const w = innerWidth, h = innerHeight;
    if (desloc) camera.setViewOffset(w, h, 0, desloc, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function redimensionar() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h); rotulos.setSize(w, h); composer.setSize(w, h);
    camera.aspect = w / h;
    aplicarDeslocamento();
  }

  // ---------- FPS: rebaixa a qualidade sozinho em computadores modestos ----------
  let ultimo = performance.now(), somaQuadros = 0, quadros = 0, rebaixamentos = 0;
  function medir() {
    const agora = performance.now(), dt = agora - ultimo; ultimo = agora;
    if (dt > 250 || document.hidden) return;                          // aba em segundo plano/pausada: não conta
    somaQuadros += dt; quadros++;
    if (quadros < 150) return;
    const media = somaQuadros / quadros; somaQuadros = 0; quadros = 0;
    if (media > 26 && rebaixamentos < 2 && nivel !== "baixa") {      // < ~38 FPS por ~4 s: desce um nível
      nivel = NIVEIS[NIVEIS.indexOf(nivel) - 1]; rebaixamentos++;
      aplicarNivel();
    }
  }

  return {
    renderer, rotulos, scene, camera, controles,

    /** Ajusta sol, área da sombra e limite de zoom ao tamanho do prédio (altura já inclui andares separados). */
    ajustarSombra(largura, profundidade, altura) {
      // área da sombra: prédio + praça + estacionamento + árvores (a rua fica a ~24 m da fachada)
      const ext = Math.max(largura / 2 + 30, profundidade / 2 + 34, altura + 12);
      const alvo = new THREE.Vector3(0, 0, profundidade * .25);
      sol.target.position.copy(alvo);
      // sol de fim de tarde vindo da frente-esquerda: sombras longas caindo para o lado visível
      sol.position.copy(alvo).addScaledVector(new THREE.Vector3(-.42, .72, .55).normalize(), 90 + altura);
      Object.assign(sol.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 90 + altura + ext * 2 });
      sol.shadow.camera.updateProjectionMatrix();
      controles.maxDistance = Math.min(110, Math.max(60, ext * 2.2));
      renderer.shadowMap.needsUpdate = true;
    },

    /** Pede para refazer a sombra estática no próximo quadro (algo parado mudou). */
    atualizarSombra() { renderer.shadowMap.needsUpdate = true; },

    /** Dia/noite: céu, névoa, luzes, reflexos e materiais que acendem à noite. */
    aplicarTema(escuro) {
      const c = escuro ? CEU.escuro : CEU.claro;
      const u = cupula.material.uniforms;
      u.zenite.value.set(c.zenite); u.meio.value.set(c.meio); u.horizonte.value.set(c.horizonte);
      scene.background = new THREE.Color(c.horizonte);
      scene.fog = new THREE.FogExp2(c.horizonte, escuro ? .0062 : .0042);   // névoa exponencial com a cor do horizonte
      document.body.style.background = `#${new THREE.Color(c.horizonte).getHexString()}`;
      scene.environment = ambiente;
      hemi.intensity = escuro ? .32 : .5; hemi.color.set(escuro ? 0x8fa2e0 : 0xdfeaff); hemi.groundColor.set(escuro ? 0x1a2030 : 0x8f9a86);
      sol.intensity = escuro ? .55 : 2.7; sol.color.set(escuro ? 0x9db4ff : 0xfff1dc);
      renderer.toneMappingExposure = 1.0;
      // reflexo do estúdio: forte só no que é liso (vidro, metal, lataria); fraco no resto, senão "lava" as sombras.
      // À noite quase some (senão o prédio "acende" sozinho).
      scene.traverse((o) => {
        const m = o.material;
        if (!m?.isMeshStandardMaterial) return;
        const liso = m.metalness > .2 || m.roughness < .3;
        m.envMapIntensity = (liso ? 1 : .22) * (escuro ? .25 : 1);
      });
      chao.material.color.set(escuro ? 0x111a17 : 0xc9dcc4);
      mat.praca.color.set(escuro ? 0x262c3a : 0xdcdfe4);
      mat.caminho.color.set(escuro ? 0x30374a : 0xc9cdd6);
      mat.tela.emissiveIntensity = escuro ? 1.4 : 0.7;
      mat.luz.emissiveIntensity = escuro ? 1.8 : 0.15;
      mat.vidro.emissive.set(escuro ? 0xffd98a : 0x000000);
      mat.vidro.emissiveIntensity = escuro ? 0.16 : 0;
      mat.luzTeto.emissiveIntensity = escuro ? 1.4 : 0.2;
      mat.lanterna.emissiveIntensity = escuro ? 1.6 : 0.4;
      mat.antena.emissiveIntensity = escuro ? 2.2 : 0.8;
      mat.catraca.emissiveIntensity = escuro ? 1.5 : 0.8;
      mat.nuvem.color.set(escuro ? 0x2c3654 : 0xffffff);
      mat.pocaLuz.visible = escuro; mat.pocaLuz.opacity = escuro ? .42 : 0;
      mat.sombraContato.opacity = escuro ? .26 : .4;
      renderer.shadowMap.needsUpdate = true;
    },

    redimensionar,

    /** Sobe o centro da imagem `px` pixels (a gaveta do celular cobre a parte de baixo). Anima em desenhar(). */
    deslocarVista(px) { deslocAlvo = Math.round(px); },

    /** Nível de qualidade: "alta" | "media" | "baixa" (o usuário pode escolher; o automático só rebaixa). */
    get qualidade() { return nivel; },
    definirQualidade(n) { if (NIVEIS.includes(n)) { nivel = n; rebaixamentos = 2; aplicarNivel(); } },
    aoMudarQualidade(fn) { aoMudarNivel = fn; },
    /** Liga/desliga a oclusão ambiental (ex.: desligada na planta 2D). */
    set oclusao(v) { aoLigado = v; },
    iniciar() { aplicarNivel(); },

    desenhar() {
      cupula.position.copy(camera.position);                          // o céu acompanha a câmera (nunca chega perto)
      if (desloc !== deslocAlvo) {
        desloc = Math.abs(deslocAlvo - desloc) < 1 ? deslocAlvo : desloc + (deslocAlvo - desloc) * 0.18;
        aplicarDeslocamento();
      }
      controles.update();
      if (nivel === "alta" && aoLigado) composer.render(); else renderer.render(scene, camera);
      rotulos.render(scene, camera);
      medir();
    },
  };
}
