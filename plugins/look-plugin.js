/**
 * look-plugin.js — حال‌وهواهای صحنه برای موتور «مدل با کد»
 *
 * فقط نور، آسمان، محیط بازتاب، زمین/گرید، نوردهی و درخشش (bloom) را تنظیم می‌کند.
 * به هندسهٔ مدل، متریال مدل یا فیزیک دست نمی‌زند.
 *
 * ساخت موتور (مطابق engine-source.html):
 *   hemi: HemisphereLight | key, fill, rimLight: DirectionalLight
 *   ground: CircleGeometry(40,64) MeshStandardMaterial | grid: GridHelper(40,40)
 *   scene.background / scene.fog / scene.environment / scene.environmentIntensity
 *   renderer.toneMapping = ACESFilmicToneMapping, toneMappingExposure = 1.05
 *
 * استفاده:
 *   import registerLooks from './look-plugin.js';
 *   const looks = registerLooks(THREE);
 *   const active = looks.apply('neonNight', { scene, renderer });
 *   // در حلقهٔ رندر:
 *   active.render(scene, camera);
 */

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uBottom;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uHorizonGlow;
  uniform float uSunAmount;
  uniform float uSunPower;
  uniform float uHorizonGlowStrength;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.72, max(h, 0.0)));
    col = mix(uBottom, col, smoothstep(-0.35, 0.03, h));
    float sun = pow(max(dot(d, normalize(uSunDir)), 0.0), uSunPower);
    col += uSunColor * (sun * uSunAmount);
    col += uHorizonGlow * (exp(-abs(h) * 10.0) * uHorizonGlowStrength);
    gl_FragColor = vec4(col, 1.0);
    #if !defined( LOOK_ENV_CAPTURE )
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }
`;

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-5);
    float contrib = max(soft, br - uThreshold) / max(br, 1e-5);
    gl_FragColor = vec4(c * contrib, 1.0);
  }
`;

const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDir;
  varying vec2 vUv;
  void main() {
    vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;
    s += texture2D(tDiffuse, vUv + uDir * 1.384615).rgb * 0.316216;
    s += texture2D(tDiffuse, vUv - uDir * 1.384615).rgb * 0.316216;
    s += texture2D(tDiffuse, vUv + uDir * 3.230769).rgb * 0.070270;
    s += texture2D(tDiffuse, vUv - uDir * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(s, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uStrength;
  varying vec2 vUv;
  void main() {
    vec3 base = texture2D(tScene, vUv).rgb;
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    gl_FragColor = vec4(base + bloom * uStrength, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const PRESETS = {
  studio: {
    id: 'studio',
    label: 'استودیو',
    labelEn: 'Studio',
    description: 'نور سفید متعادل، سایه نرم، پس‌زمینهٔ خاکستری تیره',
    exposure: 1.08,
    environmentIntensity: 0.9,
    hemi: { sky: 0xdbe8ff, ground: 0x263244, intensity: 1.0 },
    key: { color: 0xffffff, intensity: 2.6, pos: [8, 14, 9], castShadow: true, shadowRadius: 4, shadowBias: -0.0005 },
    fill: { color: 0xa9c6ff, intensity: 0.8, pos: [-9, 7, -7] },
    rim: { color: 0xffe9d2, intensity: 0.75, pos: [-5, 10, -10] },
    sky: {
      zenith: 0x1b2433, horizon: 0x2a364a, bottom: 0x10151f,
      sunDir: [0.45, 0.8, 0.4], sunColor: 0xffffff, sunAmount: 0.2, sunPower: 24,
      horizonGlow: 0x3a5a8c, horizonGlowStrength: 0.14
    },
    fog: { color: 0x263244, near: 45, far: 135 },
    background: 0x141a24,
    ground: { color: 0x222b38, roughness: 0.88, metalness: 0.05 },
    grid: { center: 0x3d5270, line: 0x263347, opacity: 0.72 },
    envPanels: [
      { color: 0xffffff, intensity: 4.0, pos: [0, 9, 0], size: [12, 12] },
      { color: 0xc9deff, intensity: 2.2, pos: [-9, 4, -3], size: [8, 8] },
      { color: 0xffe3c4, intensity: 1.6, pos: [7, 3, 7], size: [6, 6] }
    ],
    extras: [],
    glow: { strength: 0.12, threshold: 1.2, radius: 3, iterations: 2 }
  },

  goldenHour: {
    id: 'goldenHour',
    label: 'غروب طلایی',
    labelEn: 'Golden Hour',
    description: 'آفتاب کم‌ارتفاع کهربایی، سایه بلند، هالهٔ گرم افق',
    exposure: 1.14,
    environmentIntensity: 0.65,
    hemi: { sky: 0xffd8ad, ground: 0x3b2a30, intensity: 0.9 },
    key: { color: 0xffb066, intensity: 3.4, pos: [18, 4.6, 6], castShadow: true, shadowRadius: 3, shadowBias: -0.0006 },
    fill: { color: 0x86a8ff, intensity: 0.55, pos: [-10, 8, -8] },
    rim: { color: 0xff8a4a, intensity: 1.25, pos: [-12, 5, -10] },
    sky: {
      zenith: 0x2b3d70, horizon: 0xffa25e, bottom: 0x4d2b31,
      sunDir: [0.92, 0.24, 0.31], sunColor: 0xffd08a, sunAmount: 2.6, sunPower: 90,
      horizonGlow: 0xff7a45, horizonGlowStrength: 0.65
    },
    fog: { color: 0xd98a60, near: 32, far: 115 },
    background: 0xd98a60,
    ground: { color: 0x3d2e2b, roughness: 0.92, metalness: 0.02 },
    grid: { center: 0x8b5e44, line: 0x513c35, opacity: 0.65 },
    envPanels: [
      { color: 0xffb066, intensity: 5.0, pos: [12, 3.5, 4], size: [7, 7] },
      { color: 0x7fa0ff, intensity: 1.2, pos: [-8, 8, -6], size: [10, 10] }
    ],
    extras: [],
    glow: { strength: 0.5, threshold: 0.95, radius: 3.5, iterations: 2 }
  },

  neonNight: {
    id: 'neonNight',
    label: 'شب نئونی',
    labelEn: 'Neon Night',
    description: ' شب بنفش تیره، نور فیروزه‌ای و صورتی، زمین براق، درخشش قوی',
    exposure: 1.02,
    environmentIntensity: 0.45,
    hemi: { sky: 0x2b1f6b, ground: 0x090c18, intensity: 0.55 },
    key: { color: 0x38e8ff, intensity: 2.5, pos: [10, 10, 8], castShadow: true, shadowRadius: 2, shadowBias: -0.0005 },
    fill: { color: 0xff3fa4, intensity: 1.9, pos: [-10, 6, -7] },
    rim: { color: 0x9b5cff, intensity: 1.6, pos: [-4, 11, -12] },
    sky: {
      zenith: 0x050611, horizon: 0x1b1040, bottom: 0x04050d,
      sunDir: [0.2, 0.5, -0.8], sunColor: 0x00e5ff, sunAmount: 0.35, sunPower: 50,
      horizonGlow: 0xd42bff, horizonGlowStrength: 0.55
    },
    fog: { color: 0x090a1c, near: 28, far: 105 },
    background: 0x060713,
    ground: { color: 0x0b1020, roughness: 0.32, metalness: 0.35 },
    grid: { center: 0x26d9ff, line: 0x7430c8, opacity: 0.9 },
    envPanels: [
      { color: 0x00e5ff, intensity: 4.5, pos: [8, 4, 5], size: [3, 9] },
      { color: 0xff2fa0, intensity: 4.0, pos: [-8, 4, -4], size: [3, 9] },
      { color: 0x9b5cff, intensity: 2.0, pos: [0, 9, -6], size: [8, 3] }
    ],
    extras: [
      { color: 0x00e5ff, intensity: 28, distance: 20, pos: [6.5, 3.2, -4.5] },
      { color: 0xff2fa0, intensity: 24, distance: 20, pos: [-6.5, 3.2, 4.5] }
    ],
    glow: { strength: 0.85, threshold: 0.68, radius: 4, iterations: 3 }
  },

  overcastDay: {
    id: 'overcastDay',
    label: 'روز ابری',
    labelEn: 'Overcast Day',
    description: 'نور پراکندهٔ یکنواخت، سایه‌های خیلی نرم، آسمان خاکستری روشن',
    exposure: 1.0,
    environmentIntensity: 1.0,
    hemi: { sky: 0xdfe8f4, ground: 0x8e9aa8, intensity: 1.65 },
    key: { color: 0xf2f6ff, intensity: 1.45, pos: [6, 16, 7], castShadow: true, shadowRadius: 7, shadowBias: -0.0004 },
    fill: { color: 0xc8d8ee, intensity: 0.95, pos: [-9, 9, -5] },
    rim: { color: 0xe4ecf8, intensity: 0.4, pos: [-5, 8, 10] },
    sky: {
      zenith: 0x9fb0c4, horizon: 0xc9d4e0, bottom: 0x9aa6b4,
      sunDir: [0.4, 0.9, 0.3], sunColor: 0xffffff, sunAmount: 0.12, sunPower: 8,
      horizonGlow: 0xeef3fa, horizonGlowStrength: 0.18
    },
    fog: { color: 0xbcc8d6, near: 35, far: 125 },
    background: 0xbcc8d6,
    ground: { color: 0x9aa6b4, roughness: 0.96, metalness: 0.0 },
    grid: { center: 0x718296, line: 0x8796a8, opacity: 0.7 },
    envPanels: [
      { color: 0xffffff, intensity: 2.6, pos: [0, 10, 0], size: [16, 16] },
      { color: 0xe6eef8, intensity: 1.4, pos: [-8, 5, 4], size: [10, 10] }
    ],
    extras: [],
    glow: { strength: 0.0, threshold: 1.5, radius: 3, iterations: 1 }
  }
};

const ALIASES = {
  'استودیو': 'studio', 'studio': 'studio',
  'غروب طلایی': 'goldenHour', 'golden': 'goldenHour', 'goldenhour': 'goldenHour',
  'شب نئونی': 'neonNight', 'neon': 'neonNight', 'neonnight': 'neonNight',
  'روز ابری': 'overcastDay', 'overcast': 'overcastDay', 'overcastday': 'overcastDay'
};

export default function registerLooks(THREE) {
  if (!THREE || !THREE.Scene) throw new Error('registerLooks(THREE): نمونهٔ three لازم است');

  const ids = Object.keys(PRESETS);
  const state = new WeakMap(); // scene -> { original, sky, extras, envCache, glow, activeId }
  const envCache = new WeakMap(); // renderer -> Map<lookId, Texture>

  function getState(scene) {
    let s = state.get(scene);
    if (!s) {
      s = {
        original: {
          background: scene.background,
          fog: scene.fog ? scene.fog.clone() : null,
          environment: scene.environment,
          environmentIntensity: scene.environmentIntensity,
          exposure: null
        },
        sky: null,
        extras: [],
        glow: null,
        activeId: null
      };
      state.set(scene, s);
    }
    return s;
  }

  function resolveId(id) {
    if (typeof id === 'number') return ids[id] || ids[0];
    const key = String(id || '').trim().toLowerCase();
    return ALIASES[key] || ALIASES[String(id || '').trim()] || (PRESETS[id] ? id : 'studio');
  }

  /* ---------- یافتن اجزای صحنه به روش موتور ---------- */
  function discover(scene, ctx) {
    const dirs = [], hems = [];
    scene.traverse((o) => {
      if (o.isHemisphereLight) hems.push(o);
      else if (o.isDirectionalLight && !o.userData.lookPluginExtra) dirs.push(o);
    });
    const byName = (n) => scene.getObjectByName(n);
    return {
      hemi: ctx.hemi || byName('hemi') || hems[0] || null,
      key: ctx.key || byName('key') || dirs[0] || null,
      fill: ctx.fill || byName('fill') || dirs[1] || null,
      rim: ctx.rim || byName('rimLight') || byName('rim') || dirs[2] || null,
      ground: ctx.ground || byName('ground') || findGround(scene),
      grid: ctx.grid || findGrid(scene)
    };
  }

  function findGround(scene) {
    let found = null;
    scene.traverse((o) => {
      if (!found && o.isMesh && o.geometry && o.geometry.type === 'CircleGeometry' && o.geometry.parameters.radius >= 20) found = o;
    });
    return found;
  }

  function findGrid(scene) {
    let found = null;
    scene.traverse((o) => { if (!found && o.type === 'GridHelper') found = o; });
    return found;
  }

  /* ---------- آسمان ---------- */
  function makeSkyMaterial(cfg, forEnv) {
    const c = (v) => new THREE.Color(v);
    const uniforms = {
      uZenith: { value: c(cfg.zenith) },
      uHorizon: { value: c(cfg.horizon) },
      uBottom: { value: c(cfg.bottom) },
      uSunDir: { value: new THREE.Vector3(...cfg.sunDir) },
      uSunColor: { value: c(cfg.sunColor) },
      uHorizonGlow: { value: c(cfg.horizonGlow) },
      uSunAmount: { value: cfg.sunAmount },
      uSunPower: { value: cfg.sunPower },
      uHorizonGlowStrength: { value: cfg.horizonGlowStrength }
    };
    return new THREE.ShaderMaterial({
      name: forEnv ? 'LookSkyEnv' : 'LookSky',
      uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      defines: forEnv ? { LOOK_ENV_CAPTURE: '' } : {},
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: !forEnv,
      fog: false,
      toneMapped: !forEnv
    });
  }

  function makeSkyDome(look) {
    const geo = new THREE.SphereGeometry(220, 40, 24);
    const mesh = new THREE.Mesh(geo, makeSkyMaterial(look.sky, false));
    mesh.name = 'lookPluginSky';
    mesh.renderOrder = -1000;
    mesh.frustumCulled = false;
    mesh.userData.lookPluginManaged = true;
    return mesh;
  }

  function updateSky(scene, s, look) {
    if (!s.sky) {
      s.sky = makeSkyDome(look);
      scene.add(s.sky);
    } else {
      s.sky.material.dispose();
      s.sky.material = makeSkyMaterial(look.sky, false);
    }
    // آسمان پس‌زمینه را می‌پوشاند؛ رنگ fallback را هم هماهنگ نگه می‌داریم
    scene.background = null;
    s.fallbackBackground = new THREE.Color(look.background);
  }

  /* ---------- محیط بازتاب (PMREM) ---------- */
  function buildEnvironment(renderer, look) {
    if (!renderer || !THREE.PMREMGenerator) return null;
    let cache = envCache.get(renderer);
    if (!cache) { cache = new Map(); envCache.set(renderer, cache); }
    if (cache.has(look.id)) return cache.get(look.id);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), makeSkyMaterial(look.sky, true));
    envScene.add(dome);

    for (const p of look.envPanels || []) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(p.color).multiplyScalar(p.intensity),
        side: THREE.DoubleSide,
        toneMapped: false
      });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(p.size[0], p.size[1]), mat);
      panel.position.set(...p.pos);
      panel.lookAt(0, 0, 0);
      envScene.add(panel);
    }

    let tex = null;
    try {
      tex = pmrem.fromScene(envScene, 0.04).texture;
      tex.userData = { lookPluginEnv: look.id };
      cache.set(look.id, tex);
    } catch (e) {
      // در صورت ناتوانی GPU، محیط قبلی موتور حفظ می‌شود
    }
    dome.geometry.dispose();
    dome.material.dispose();
    envScene.traverse((o) => {
      if (o.isMesh && o !== dome) { o.geometry.dispose(); o.material.dispose(); }
    });
    pmrem.dispose();
    return tex;
  }

  /* ---------- درخشش ساده (Bloom) فقط با THREE core ---------- */
  function createGlowPass(renderer) {
    const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const qGeo = new THREE.PlaneGeometry(2, 2);
    const passScene = new THREE.Scene();
    const quad = new THREE.Mesh(qGeo, null);
    quad.frustumCulled = false;
    passScene.add(quad);

    const isWebGL2 = renderer.capabilities.isWebGL2;
    const floatOK = isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
    const type = floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const samples = isWebGL2 ? 4 : 0;
    const baseOpts = { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };

    const rtScene = new THREE.WebGLRenderTarget(1, 1, { ...baseOpts, depthBuffer: true, samples });
    const rtA = new THREE.WebGLRenderTarget(1, 1, baseOpts);
    const rtB = new THREE.WebGLRenderTarget(1, 1, baseOpts);

    const brightMat = new THREE.ShaderMaterial({
      name: 'LookBright', vertexShader: QUAD_VERT, fragmentShader: BRIGHT_FRAG,
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 1 }, uKnee: { value: 0.4 } },
      depthTest: false, depthWrite: false, toneMapped: false
    });
    const blurMat = new THREE.ShaderMaterial({
      name: 'LookBlur', vertexShader: QUAD_VERT, fragmentShader: BLUR_FRAG,
      uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } },
      depthTest: false, depthWrite: false, toneMapped: false
    });
    const compositeMat = new THREE.ShaderMaterial({
      name: 'LookComposite', vertexShader: QUAD_VERT, fragmentShader: COMPOSITE_FRAG,
      uniforms: { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0.5 } },
      depthTest: false, depthWrite: false, toneMapped: true
    });

    let cfg = { strength: 0.5, threshold: 1.0, radius: 3, iterations: 2 };
    let enabled = true;
    const size = new THREE.Vector2();
    let w = 0, h = 0, bw = 0, bh = 0;

    function setSize(pw, ph) {
      if (pw === w && ph === h) return;
      w = Math.max(1, Math.floor(pw));
      h = Math.max(1, Math.floor(ph));
      bw = Math.max(1, Math.floor(w / 2));
      bh = Math.max(1, Math.floor(h / 2));
      rtScene.setSize(w, h);
      rtA.setSize(bw, bh);
      rtB.setSize(bw, bh);
    }

    function setConfig(glow) {
      cfg = { ...cfg, ...glow };
      brightMat.uniforms.uThreshold.value = cfg.threshold;
      brightMat.uniforms.uKnee.value = Math.max(0.05, cfg.threshold * 0.35);
      compositeMat.uniforms.uStrength.value = cfg.strength;
      enabled = cfg.strength > 0.001;
    }

    function render(scene, camera) {
      if (!enabled) { renderer.render(scene, camera); return; }
      renderer.getDrawingBufferSize(size);
      setSize(size.x, size.y);

      const prevTarget = renderer.getRenderTarget();
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = true;

      // 1) صحنه به بافر خطی HDR
      renderer.setRenderTarget(rtScene);
      renderer.render(scene, camera);

      // 2) استخراج قسمت روشن
      quad.material = brightMat;
      brightMat.uniforms.tDiffuse.value = rtScene.texture;
      renderer.setRenderTarget(rtA);
      renderer.render(passScene, qCam);

      // 3) محو کردن جداگانه در دو جهت
      quad.material = blurMat;
      for (let i = 0; i < (cfg.iterations || 2); i++) {
        const spread = (cfg.radius || 3) * (1 + i * 0.7);
        blurMat.uniforms.tDiffuse.value = rtA.texture;
        blurMat.uniforms.uDir.value.set(spread / bw, 0);
        renderer.setRenderTarget(rtB);
        renderer.render(passScene, qCam);

        blurMat.uniforms.tDiffuse.value = rtB.texture;
        blurMat.uniforms.uDir.value.set(0, spread / bh);
        renderer.setRenderTarget(rtA);
        renderer.render(passScene, qCam);
      }

      // 4) ترکیب + tone mapping همانند موتور
      quad.material = compositeMat;
      compositeMat.uniforms.tScene.value = rtScene.texture;
      compositeMat.uniforms.tBloom.value = rtA.texture;
      renderer.setRenderTarget(null);
      renderer.render(passScene, qCam);

      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
    }

    function dispose() {
      rtScene.dispose(); rtA.dispose(); rtB.dispose();
      qGeo.dispose(); brightMat.dispose(); blurMat.dispose(); compositeMat.dispose();
    }

    setConfig(cfg);
    return { render, setConfig, setEnabled: (v) => { enabled = !!v; }, dispose, targets: { rtScene, rtA, rtB } };
  }

  /* ---------- اعمال حال‌وهوا ---------- */
  function apply(id, ctx) {
    if (ctx && ctx.isScene) ctx = { scene: ctx };
    const scene = ctx && ctx.scene;
    if (!scene) throw new Error('looks.apply(id, { scene, renderer }) نیاز است');
    const renderer = ctx.renderer || null;
    const camera = ctx.camera || null;
    const look = PRESETS[resolveId(id)];
    const s = getState(scene);
    const L = discover(scene, ctx || {});

    // ذخیرهٔ وضعیت اولیه برای restore()
    if (!s.original.saved) {
      s.original.saved = true;
      s.original.renderer = renderer;
      s.original.exposure = renderer ? renderer.toneMappingExposure : null;
      s.original.ground = L.ground && L.ground.material ? {
        mat: L.ground.material,
        color: L.ground.material.color ? L.ground.material.color.clone() : null,
        roughness: L.ground.material.roughness,
        metalness: L.ground.material.metalness
      } : null;
      s.original.grid = L.grid && L.grid.geometry && L.grid.geometry.attributes.color ? {
        grid: L.grid,
        colors: L.grid.geometry.attributes.color.array.slice(),
        opacity: L.grid.material ? L.grid.material.opacity : 1,
        transparent: L.grid.material ? L.grid.material.transparent : false
      } : null;
    }

    // نورها
    if (L.hemi) {
      L.hemi.color.setHex(look.hemi.sky);
      L.hemi.groundColor.setHex(look.hemi.ground);
      L.hemi.intensity = look.hemi.intensity;
    }
    for (const [light, cfg] of [[L.key, look.key], [L.fill, look.fill], [L.rim, look.rim]]) {
      if (!light || !cfg) continue;
      light.color.setHex(cfg.color);
      light.intensity = cfg.intensity;
      if (cfg.pos) light.position.set(...cfg.pos);
      if (cfg.castShadow !== undefined && light.isDirectionalLight) {
        light.castShadow = cfg.castShadow;
        light.shadow.radius = cfg.shadowRadius ?? 3;
        light.shadow.bias = cfg.shadowBias ?? -0.0005;
      }
    }

    // نورهای تکمیلی مخصوص حال‌وهوا (فقط برای شب نئونی)
    for (const p of s.extras) { scene.remove(p); p.dispose(); }
    s.extras = [];
    for (const cfg of look.extras || []) {
      const p = new THREE.PointLight(cfg.color, cfg.intensity, cfg.distance || 20, 2);
      p.position.set(...cfg.pos);
      p.castShadow = false;
      p.userData.lookPluginExtra = true;
      scene.add(p);
      s.extras.push(p);
    }

    // آسمان و مه
    updateSky(scene, s, look);
    if (scene.fog && scene.fog.isFog) {
      scene.fog.color.setHex(look.fog.color);
      scene.fog.near = look.fog.near;
      scene.fog.far = look.fog.far;
    } else {
      scene.fog = new THREE.Fog(look.fog.color, look.fog.near, look.fog.far);
    }

    // محیط بازتاب و نوردهی
    const env = buildEnvironment(renderer, look);
    if (env) scene.environment = env;
    scene.environmentIntensity = look.environmentIntensity;
    if (renderer) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = look.exposure;
    }

    // زمین و گرید (فقط رنگ/زبری، بدون تغییر هندسه)
    if (L.ground && L.ground.material) {
      const m = L.ground.material;
      if (m.color) m.color.setHex(look.ground.color);
      if ('roughness' in m) m.roughness = look.ground.roughness;
      if ('metalness' in m) m.metalness = look.ground.metalness;
      m.needsUpdate = true;
    }
    recolorGrid(L.grid, look.grid, THREE);

    // درخشش
    let glow = null;
    if (renderer && look.glow && look.glow.strength > 0.001) {
      if (!s.glow) s.glow = createGlowPass(renderer);
      s.glow.setConfig(look.glow);
      glow = s.glow;
    } else if (s.glow) {
      s.glow.setEnabled(false);
    }

    s.activeId = look.id;
    return {
      id: look.id,
      look,
      glow,
      lights: L,
      render(sc = scene, cam = camera || ctx.camera) {
        if (glow && cam) glow.render(sc, cam);
        else if (renderer) renderer.render(sc, cam);
      }
    };
  }

  function recolorGrid(grid, cfg, THREE_) {
    if (!grid || !grid.geometry || !grid.geometry.attributes.color) return;
    const attr = grid.geometry.attributes.color;
    const c1 = new THREE_.Color(cfg.center), c2 = new THREE_.Color(cfg.line);
    const lines = Math.floor(attr.count / 4);
    const centerIdx = Math.floor(lines / 2); // مطابق GridHelper: i === divisions/2
    for (let i = 0; i < lines; i++) {
      const c = (i === centerIdx) ? c1 : c2;
      for (let k = 0; k < 4; k++) attr.setXYZ(i * 4 + k, c.r, c.g, c.b);
    }
    attr.needsUpdate = true;
    if (grid.material) {
      grid.material.transparent = cfg.opacity < 1;
      grid.material.opacity = cfg.opacity;
      grid.material.needsUpdate = true;
    }
  }

  function restore(scene) {
    const s = state.get(scene);
    if (!s) return;
    if (s.sky) { scene.remove(s.sky); s.sky.geometry.dispose(); s.sky.material.dispose(); s.sky = null; }
    for (const p of s.extras) { scene.remove(p); p.dispose(); }
    s.extras = [];
    if (s.glow) { s.glow.dispose(); s.glow = null; }
    scene.background = s.original.background;
    scene.fog = s.original.fog;
    scene.environment = s.original.environment;
    scene.environmentIntensity = s.original.environmentIntensity;
    if (s.original.exposure !== null && s.original.renderer) {
      s.original.renderer.toneMappingExposure = s.original.exposure;
    }
    if (s.original.ground) {
      const g = s.original.ground, m = g.mat;
      if (g.color && m.color) m.color.copy(g.color);
      if ('roughness' in m) m.roughness = g.roughness;
      if ('metalness' in m) m.metalness = g.metalness;
      m.needsUpdate = true;
    }
    if (s.original.grid) {
      const g = s.original.grid;
      g.grid.geometry.attributes.color.array.set(g.colors);
      g.grid.geometry.attributes.color.needsUpdate = true;
      if (g.grid.material) {
        g.grid.material.opacity = g.opacity;
        g.grid.material.transparent = g.transparent;
        g.grid.material.needsUpdate = true;
      }
    }
    state.delete(scene);
  }

  return {
    version: '1.0.0',
    ids,
    labels: Object.fromEntries(ids.map((id) => [id, PRESETS[id].label])),
    looks: Object.fromEntries(ids.map((id) => [id, { ...PRESETS[id] }])),
    list: () => ids.map((id) => ({ id, label: PRESETS[id].label, labelEn: PRESETS[id].labelEn, description: PRESETS[id].description, hasGlow: PRESETS[id].glow.strength > 0 })),
    get: (id) => PRESETS[resolveId(id)] || null,
    apply,
    restore,
    createGlowPass: (renderer) => createGlowPass(renderer),
    dispose(renderer) {
      const cache = renderer && envCache.get(renderer);
      if (cache) { for (const t of cache.values()) t.dispose(); envCache.delete(renderer); }
    }
  };
}
