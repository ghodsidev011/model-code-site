/**
 * materials-plugin.js — پلاگین متریال و بافت (ایجنت ۲)
 * ---------------------------------------------------------------
 * مستقل از موتور اصلی ساخته شده است؛ هیچ بخشی از موتور بازنویسی یا
 * تغییر نمی‌کند. فقط بافت‌های رویه‌ای (procedural) و متریال‌های PBR
 * آماده را تولید و ثبت می‌کند — بدون هیچ فایل عکس خارجی.
 *
 * استفاده:
 *   import registerMaterials from './materials-plugin.js';
 *   const MATS = registerMaterials(THREE);
 *   mesh.material = MATS.marble;
 *
 * کلیدها: leather | brushedMetal | wood | marble | brick | rust
 */

// ================================================================
// ابزارهای رویه‌ای — نویز و رَستِر
// ================================================================

/** مولد شبه‌تصادفی با بذر (Mulberry32) تا بافت‌ها تکرارپذیر باشند */
function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** جدول اعداد تصادفی برای نویز مقداری (value noise) */
function makeNoise(seed) {
  const rng = makeRng(seed);
  const size = 256;
  const table = new Float32Array(size);
  for (let i = 0; i < size; i++) table[i] = rng();
  const perm = new Uint8Array(size);
  for (let i = 0; i < size; i++) perm[i] = i;
  for (let i = size - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
  }
  const fade = (t) => t * t * (3 - 2 * t);
  const at = (x, y) => table[perm[(x + perm[y & 255]) & 255]];
  // نویز مقداری دوبعدی با درون‌یابی نرم
  function noise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const a = at(xi, yi), b = at(xi + 1, yi);
    const c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }
  /** fBm — چند لایه نویز با فرکانس‌های دوبرابرشونده */
  function fbm(x, y, octaves) {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise2(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }
  return { noise2, fbm };
}

/** بوم نقاشی خام (اندازه، بوم، بافت ۲بعدی) */
function makeCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  return { canvas, ctx };
}

/** تبدیل میدان ارتفاع (Float32) به NormalMap قابل استفاده در PBR */
function heightToNormal(height, size, strength) {
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const hAt = (x, y) =>
    height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      // نرمال‌سازی بردار (-dx, -dy, 1)
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * size + x) * 4;
      px[i]     = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      px[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      px[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** تبدیل میدان مقدار (0..1) به RoughnessMap خاکستری */
function fieldToGray(field, size) {
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(Math.min(1, Math.max(0, field[i])) * 255);
    px[i * 4] = v; px[i * 4 + 1] = v; px[i * 4 + 2] = v; px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** بسته‌بندی بوم به THREE.CanvasTexture با تنظیمات استاندارد PBR */
function toTexture(THREE, canvas, { srgb = false, repeat = 1 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** تارِجیب خطی دو رنگ RGB [r,g,b] */
function lerpColor(c1, c2, t) {
  t = Math.min(1, Math.max(0, t));
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * t),
    Math.round(c1[1] + (c2[1] - c1[1]) * t),
    Math.round(c1[2] + (c2[2] - c1[2]) * t),
  ];
}

// ================================================================
// بافت ۱ — چرم دانه‌دار (Leather)
// میدان ارتفاع = fBm نرم + حفره‌های تاریک با فاصله تا نقاط تصادفی
// ================================================================
function generateLeather(THREE, size = 512) {
  const rng = makeRng(1101);
  const { fbm } = makeNoise(7);
  // بافت دانه چرم با نویز ورلی (Worley) — شبکه نقطهٔ جیتر‌دار درون‌پذیر (tiling)
  // F1 = نزدیک‌ترین، F2 = دومین نزدیک‌ترین؛ شیار چرم = اختلاف F2-F1 کوچک
  const cells = 26; // تعداد سلول در هر ضلع → دانهٔ ریز
  const cellSize = size / cells;
  const pts = [];
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      pts.push([
        (cx + 0.5 + (rng() - 0.5) * 0.9) * cellSize,
        (cy + 0.5 + (rng() - 0.5) * 0.9) * cellSize,
      ]);
    }
  }
  const height = new Float32Array(size * size);
  const crease = new Float32Array(size * size); // 1 = داخل شیار
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let f1 = 1e9, f2 = 1e9;
      // همسایه‌های ۳×۳ برای درون‌پذیری (tiling) بدون درز
      const gx = Math.floor(x / cellSize), gy = Math.floor(y / cellSize);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const jx = gx + ox, jy = gy + oy;
          const cxx = ((jx % cells) + cells) % cells;
          const cyy = ((jy % cells) + cells) % cells;
          const p = pts[cyy * cells + cxx];
          // آفست بر اساس پیچش ایندکس ستون/سطر — کلید درون‌پذیری بدون درز
          const px_ = p[0] + Math.floor((jx - cxx) / cells) * size;
          const py_ = p[1] + Math.floor((jy - cyy) / cells) * size;
          const ddx = px_ - x, ddy = py_ - y;
          const d = Math.sqrt(ddx * ddx + ddy * ddy);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
      }
      const edge = f2 - f1; // کوچک = مرز سلول‌ها
      const c = Math.max(0, 1 - edge / 9); // شیار باریک متناسب با سلول ریز
      const n = fbm(x / size * 6, y / size * 6, 5); // موج کلی پوست
      const fine = fbm(x / size * 24, y / size * 24, 3); // زبری ریز
      crease[i] = c * c;
      height[i] = n * 0.5 + fine * 0.25 - crease[i] * 0.45;
    }
  }
  // نقشه رنگ — قهوه‌ای گرم؛ شیارها تیره‌تر
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const base = [104, 64, 40], light = [148, 100, 62], dark = [52, 30, 19];
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = (i / size) | 0;
    const n = fbm(x / size * 6, y / size * 6, 5);
    let c = lerpColor(base, light, n * 0.9);
    c = lerpColor(c, dark, crease[i] * 0.8);
    px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // زبری — چرم مات است؛ شیارها کمی زبرتر
  const rough = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) rough[i] = 0.7 + crease[i] * 0.25;

  return {
    map: toTexture(THREE, canvas, { srgb: true, repeat: 2 }),
    normalMap: toTexture(THREE, heightToNormal(height, size, 2), { repeat: 2 }),
    roughnessMap: toTexture(THREE, fieldToGray(rough, size), { repeat: 2 }),
    params: { color: 0xffffff, metalness: 0.0, roughness: 1.0 },
  };
}

// ================================================================
// بافت ۲ — فلز برس‌خورده (Brushed Metal)
// خطوط افقی کشیده (نویز کشیده در محور X) برای رگه‌های سایش
// ================================================================
function generateBrushedMetal(THREE, size = 512) {
  const { noise2, fbm } = makeNoise(21);
  const height = new Float32Array(size * size);
  const streak = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    // هر سطر یک آفست تصادفی دارد تا خط‌ها پیوسته و افقی باشند
    const rowPhase = noise2(y * 0.9, 3.7) * 40;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // نویز خیلی کشیده در X = خط‌های برس
      const s = fbm(x / size * 60, y / size * 3 + rowPhase * 0.05, 4);
      const fine = noise2(x * 0.8, y * 0.08) * 0.3;
      streak[i] = s * 0.7 + fine;
      height[i] = streak[i];
    }
  }
  // نقشه رنگ — خاکستری فلزی با روشن/تیره شدن رگه‌ها
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(165 + streak[i] * 80); // 165..245 — فلز روشن
    px[i * 4] = v; px[i * 4 + 1] = v; px[i * 4 + 2] = Math.round(v * 1.02);
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // زبری ناهم‌سو (anisotropic): در جهت خطوط صاف‌تر
  const rough = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) rough[i] = 0.18 + (1 - streak[i]) * 0.28;

  return {
    map: toTexture(THREE, canvas, { srgb: true }),
    normalMap: toTexture(THREE, heightToNormal(height, size, 0.8)),
    roughnessMap: toTexture(THREE, fieldToGray(rough, size)),
    params: { color: 0xd8dce0, metalness: 1.0, roughness: 1.0 },
  };
}

// ================================================================
// بافت ۳ — چوب رگه‌دار (Wood)
// حلقه‌های رشد: sin(فاصله از مرکز × فرکانس + اغتشاش fBm)
// رگه‌ها در یک محور کشیده می‌شوند
// ================================================================
function generateWood(THREE, size = 512) {
  const { fbm } = makeNoise(33);
  const height = new Float32Array(size * size);
  const ring = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // فاصله از مرکز با کشیدگی افقی ۱ به ۶ (رگه‌های افقی)
      const dx = (x - size / 2) / 6;
      const dy = y - size / 2;
      const warp = fbm(x / size * 4, y / size * 4, 4) * 26; // اغتشاش حلقه‌ها
      const d = Math.sqrt(dx * dx + dy * dy * 0.35);
      const r = Math.sin(d * 0.55 + warp) * 0.5 + 0.5; // حلقه‌های رشد
      const fiber = fbm(x / size * 90, y / size * 8, 3); // الیاف ریز
      ring[i] = r * 0.8 + fiber * 0.2;
      height[i] = ring[i] * 0.6 + fiber * 0.4;
    }
  }
  // نقشه رنگ — قهوه‌ای عسلی؛ حلقه‌های تیره = رگه
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const light = [176, 128, 74], dark = [110, 70, 38];
  for (let i = 0; i < size * size; i++) {
    const c = lerpColor(dark, light, ring[i]);
    px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // زبری — روی رگه‌های تیره کمی زبرتر
  const rough = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) rough[i] = 0.5 + (1 - ring[i]) * 0.3;

  return {
    map: toTexture(THREE, canvas, { srgb: true }),
    normalMap: toTexture(THREE, heightToNormal(height, size, 1.2)),
    roughnessMap: toTexture(THREE, fieldToGray(rough, size)),
    params: { color: 0xffffff, metalness: 0.0, roughness: 1.0 },
  };
}

// ================================================================
// بافت ۴ — مرمر (Marble)
// رگه‌ها: sin(x×فرکانس + اغتشاش fBm چنداکتاوی) → عرشه‌های نازک کلسیمی
// MeshPhysicalMaterial با clearcoat برای جلای سنگ
// ================================================================
function generateMarble(THREE, size = 512) {
  const { fbm } = makeNoise(55);
  const height = new Float32Array(size * size);
  const vein = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const t = fbm(x / size * 5, y / size * 5, 6) * 14; // اغتشاش رگه
      const v = Math.abs(Math.sin((x / size * 4 + y / size * 1.5) * Math.PI + t));
      const line = Math.pow(1 - v, 6); // رگه‌های باریک و پرکنتراست
      vein[i] = line;
      height[i] = -line * 0.6 + fbm(x / size * 10, y / size * 10, 4) * 0.3;
    }
  }
  // نقشه رنگ — سفید با رگه‌های خاکستری-آبی
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const white = [240, 240, 242], gray = [168, 174, 184], deep = [96, 102, 116];
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = (i / size) | 0;
    const soft = fbm(x / size * 5, y / size * 5, 6) * 0.5; // سایه‌روشن کلی
    let c = lerpColor(white, gray, soft);
    c = lerpColor(c, deep, vein[i]);
    px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // زبری — سنگ صیقلی، روی رگه‌ها کمی مات‌تر
  const rough = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) rough[i] = 0.12 + vein[i] * 0.25;

  return {
    map: toTexture(THREE, canvas, { srgb: true }),
    normalMap: toTexture(THREE, heightToNormal(height, size, 1.5)),
    roughnessMap: toTexture(THREE, fieldToGray(rough, size)),
    params: { color: 0xffffff, metalness: 0.0, roughness: 1.0 },
  };
}

// ================================================================
// بافت ۵ — آجر (Brick)
// الگوی آجری چیده‌شده (ردیف‌های یک‌درمیان آفست‌دار) + ملات بین آجرها
// رنگ هر آجر با نویز کمی متفاوت + سایش لبه‌ها
// ================================================================
function generateBrick(THREE, size = 512) {
  const { fbm } = makeNoise(88);
  const rng = makeRng(88);
  const rows = 8, brickH = size / rows, brickW = size / 4;
  const mortar = 8; // ضخامت ملات به پیکسل
  // رنگ پایه هر آجر از قبل تعیین می‌شود
  const rowColors = [];
  for (let r = 0; r < rows; r++) {
    const cols = [];
    for (let c = 0; c < 5; c++) {
      const t = rng();
      cols.push(lerpColor([146, 66, 50], [172, 96, 70], t));
    }
    rowColors.push(cols);
  }
  const height = new Float32Array(size * size);
  const inBrick = new Float32Array(size * size);
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / brickH);
    const yInRow = y - row * brickH;
    const offset = (row % 2) * brickW * 0.5; // ردیف‌های یک‌درمیان
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const xc = (x + offset) % size;
      const col = Math.floor(xc / brickW) % 5;
      const xInBrick = xc - Math.floor(xc / brickW) * brickW;
      // فاصله تا لبه آجر → ملات
      const edge = Math.min(xInBrick, brickW - xInBrick, yInRow, brickH - yInRow);
      const isBrick = edge > mortar / 2 ? 1 : Math.max(0, edge / (mortar / 2));
      inBrick[i] = isBrick;
      const n = fbm(x / size * 8, y / size * 8, 4); // نویز سطح
      // رنگ نهایی: آجر با نویز + ملات خاکستری
      const base = rowColors[row][col];
      let c = lerpColor(base, [base[0] * 0.8, base[1] * 0.78, base[2] * 0.75], n * 0.6);
      c = lerpColor([150, 148, 142], c, isBrick);
      px[i * 4] = Math.round(c[0]); px[i * 4 + 1] = Math.round(c[1]);
      px[i * 4 + 2] = Math.round(c[2]); px[i * 4 + 3] = 255;
      height[i] = isBrick * (0.6 + n * 0.3) - 0.3; // آجر برجسته، ملات فرورفته
    }
  }
  ctx.putImageData(img, 0, 0);
  // زبری — ملات زبرتر از آجر
  const rough = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    rough[i] = inBrick[i] > 0.5 ? 0.62 + (1 - inBrick[i]) * 0.2 : 0.9;
  }

  return {
    map: toTexture(THREE, canvas, { srgb: true }),
    normalMap: toTexture(THREE, heightToNormal(height, size, 3)),
    roughnessMap: toTexture(THREE, fieldToGray(rough, size)),
    params: { color: 0xffffff, metalness: 0.0, roughness: 1.0 },
  };
}

// ================================================================
// بافت ۶ — زنگ (Rust)
// پچ‌های زنگ = آستانه‌گذاری روی fBm؛ فلز برهنه از میان پچ‌ها پیدا است
// metalnessMap و roughnessMap جداگانه — این همان ترکیب PBR واقعی است
// ================================================================
function generateRust(THREE, size = 512) {
  const { fbm } = makeNoise(101);
  const metal = new Float32Array(size * size); // 1 = فلز برهنه
  const rust = new Float32Array(size * size);  // شدت زنگ
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const u = x / size, v = y / size;
      const n = fbm(u * 7, v * 7, 5);
      const detail = fbm(u * 30, v * 30, 3);
      // آستانه نویز → پچ‌های نامنظم زنگ
      const rustMask = Math.min(1, Math.max(0, (n - 0.42) * 4));
      metal[i] = 1 - rustMask;
      rust[i] = rustMask * (0.6 + detail * 0.4);
      height[i] = rust[i] * 0.5 + detail * 0.2; // زنگ برجسته (خوردگی)
    }
  }
  // نقشه رنگ — نارنجی-قهوه‌ای زنگ روی خاکستری فلزی
  const { canvas, ctx } = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const px = img.data;
  const steel = [132, 136, 140];
  const rustA = [168, 84, 34], rustB = [94, 48, 26];
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = (i / size) | 0;
    const patch = fbm(x / size * 7, y / size * 7, 5);
    const rc = lerpColor(rustB, rustA, Math.min(1, patch * 1.4));
    let c = lerpColor(steel, rc, rust[i]);
    px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // زبری — زنگ بسیار زبر، فلز صیقلی‌تر
  const rough = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) rough[i] = 0.9 - metal[i] * 0.55;

  return {
    map: toTexture(THREE, canvas, { srgb: true }),
    normalMap: toTexture(THREE, heightToNormal(height, size, 2)),
    roughnessMap: toTexture(THREE, fieldToGray(rough, size)),
    metalnessMap: toTexture(THREE, fieldToGray(metal, size)),
    params: { color: 0xffffff, metalness: 1.0, roughness: 1.0 },
  };
}

// ================================================================
// ثبت متریال‌ها
// ================================================================
/**
 * registerMaterials(THREE)
 * آبجکتی از متریال‌های آمادهٔ PBR برمی‌گرداند؛ هر متریال آمادهٔ
 * اختصاص به mesh.material است.
 */
export default function registerMaterials(THREE) {
  const leather = generateLeather(THREE);
  const brushed = generateBrushedMetal(THREE);
  const wood = generateWood(THREE);
  const marble = generateMarble(THREE);
  const brick = generateBrick(THREE);
  const rust = generateRust(THREE);

  return {
    /** چرم دانه‌دار — مات، بدون فلز */
    leather: new THREE.MeshStandardMaterial({
      map: leather.map,
      normalMap: leather.normalMap,
      roughnessMap: leather.roughnessMap,
      metalness: leather.params.metalness,
      roughness: leather.params.roughness,
      color: leather.params.color,
    }),

    /** فلز برس‌خورده — تمام‌فلز با زبری ناهم‌سو */
    brushedMetal: new THREE.MeshStandardMaterial({
      map: brushed.map,
      normalMap: brushed.normalMap,
      roughnessMap: brushed.roughnessMap,
      metalness: brushed.params.metalness,
      roughness: brushed.params.roughness,
      color: brushed.params.color,
    }),

    /** چوب رگه‌دار — حلقه‌های رشد با اغتشاش طبیعی */
    wood: new THREE.MeshStandardMaterial({
      map: wood.map,
      normalMap: wood.normalMap,
      roughnessMap: wood.roughnessMap,
      metalness: wood.params.metalness,
      roughness: wood.params.roughness,
      color: wood.params.color,
    }),

    /** مرمر — سنگ جلاخورده با Clearcoat */
    marble: new THREE.MeshPhysicalMaterial({
      map: marble.map,
      normalMap: marble.normalMap,
      roughnessMap: marble.roughnessMap,
      metalness: marble.params.metalness,
      roughness: marble.params.roughness,
      color: marble.params.color,
      clearcoat: 0.6,
      clearcoatRoughness: 0.25,
    }),

    /** آجر — با ملات فرورفته و رنگ نامنظم آجرها */
    brick: new THREE.MeshStandardMaterial({
      map: brick.map,
      normalMap: brick.normalMap,
      roughnessMap: brick.roughnessMap,
      metalness: brick.params.metalness,
      roughness: brick.params.roughness,
      color: brick.params.color,
    }),

    /** زنگ — ترکیب فلز/زنگ با metalnessMap واقعی */
    rust: new THREE.MeshStandardMaterial({
      map: rust.map,
      normalMap: rust.normalMap,
      roughnessMap: rust.roughnessMap,
      metalnessMap: rust.metalnessMap,
      metalness: rust.params.metalness,
      roughness: rust.params.roughness,
      color: rust.params.color,
    }),
  };
}
