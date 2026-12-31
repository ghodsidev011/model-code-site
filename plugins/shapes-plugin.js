/* ============================================================
   shapes-plugin.js — پلاگین مستقل شکل‌های پارامتریک
   سبک هم‌نسخه با موتور «مدل با کد»، اما بدون وابستگی به آن.
   قراردادها: مبدأ هر geometry نزدیک مرکز شکل، محور y بالا،
   واحد اندازه‌ها متر، نرمال‌ها همیشه درست محاسبه می‌شوند.
   استفاده:
     import registerShapes from './shapes-plugin.js';
     const shapes = registerShapes(THREE);
     const geo = shapes.gear({ teeth: 18, radius: 0.3 });
   ============================================================ */

export default function registerShapes(THREE){
  const TAU = Math.PI * 2;

  /* ---------- کمک‌تابع‌ها ---------- */
  function positive(...vals){
    for (const v of vals) if (!(typeof v === 'number' && isFinite(v) && v > 0)) throw new Error('اندازه‌ها باید عددی بزرگ‌تر از صفر باشند');
  }
  function num(v, def){ return (v === undefined || v === null || v === '' || isNaN(v)) ? def : v; }

  // ادغام چند geometry (خودکفا؛ بدون BufferGeometryUtils)
  function mergeGeos(list){
    const parts = list.filter(Boolean).map(g => {
      const h = g.index ? g.toNonIndexed() : g;
      if (!h.attributes.normal) h.computeVertexNormals();
      if (!h.attributes.uv) h.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(h.attributes.position.count * 2), 2));
      return h;
    });
    if (!parts.length) throw new Error('هیچ قطعه‌ای برای ادغام نیست');
    let count = 0;
    for (const g of parts) count += g.attributes.position.count;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    let o3 = 0, o2 = 0;
    for (const g of parts){
      pos.set(g.attributes.position.array, o3);
      nor.set(g.attributes.normal.array, o3);
      uv.set(g.attributes.uv.array, o2);
      o3 += g.attributes.position.array.length;
      o2 += g.attributes.uv.array.length;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }

  // آوردن مرکز جعبه‌محیطی geometry به مبدأ
  function centerGeo(geo){
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    geo.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2);
    return geo;
  }

  // شش‌ضلعی منتظم برای سر پیچ و مهره
  function hexagonShape(R){
    const shape = new THREE.Shape();
    for (let i = 0; i < 6; i++){ const a = i * Math.PI / 3; const x = R * Math.cos(a), y = R * Math.sin(a); if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y); }
    shape.closePath();
    return shape;
  }

  // نمونه‌برداری مارپیچ حول محور y (از y=0 تا h)
  function helixPoints(R, h, turns, n){
    const pts = [];
    for (let i = 0; i <= n; i++){
      const t = i / n, a = TAU * turns * t;
      pts.push(new THREE.Vector3(R * Math.cos(a), h * t, R * Math.sin(a)));
    }
    return pts;
  }

  function tubeAlong(points, radius, radialSegs, tubularSegs){
    const curve = points.length === 2
      ? new THREE.LineCurve3(points[0], points[1])
      : new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const tube = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
    const caps = [points[0], points[points.length - 1]].map(p => { const s = new THREE.SphereGeometry(radius, radialSegs, Math.max(6, radialSegs - 2)); s.translate(p.x, p.y, p.z); return s; });
    return mergeGeos([tube, ...caps]);
  }

  /* ---------- شکل‌ها ---------- */
  const shapes = {

    // چرخ‌دنده با دندانهٔ ذوزنقه‌ای و سوراخ مرکزی؛ محور چرخش y
    gear({ teeth = 18, radius = 0.3, module = 0, thickness = 0, holeDiameter = 0, bevel = 0, bevelSegments = 2 } = {}){
      teeth = Math.round(teeth);
      if (!Number.isInteger(teeth) || teeth < 5 || teeth > 120) throw new Error('تعداد دنده باید عدد صحیح بین ۵ تا ۱۲۰ باشد');
      let R = num(radius, 0.3);
      if (num(module, 0) > 0) R = module * (teeth + 2) / 2;
      positive(R);
      const h = num(thickness, 0) > 0 ? thickness : R * 0.3;
      positive(h);
      const m = 2 * R / (teeth + 2);
      const root = Math.max(R * 0.55, R - 2.25 * m);
      const bore = num(holeDiameter, 0) > 0 ? holeDiameter / 2 : Math.max(R * 0.12, m * 0.8);
      if (bore >= root * 0.9) throw new Error('سوراخ چرخ‌دنده خیلی بزرگ است؛ قطر سوراخ را کمتر کن');
      const pitch = TAU / teeth;
      const shape = new THREE.Shape();
      let first = true;
      const pt = (ang, rad) => [rad * Math.sin(ang), rad * Math.cos(ang)];
      for (let i = 0; i < teeth; i++){
        const th = i * pitch;
        const seq = [[th - 0.28 * pitch, root], [th - 0.13 * pitch, R], [th + 0.13 * pitch, R], [th + 0.28 * pitch, root], [th + 0.5 * pitch, root]];
        for (const [ang, rad] of seq){
          const [x, y] = pt(ang, rad);
          if (first){ shape.moveTo(x, y); first = false; } else shape.lineTo(x, y);
        }
      }
      shape.closePath();
      const hole = new THREE.Path(); hole.absarc(0, 0, bore, 0, TAU, true); shape.holes.push(hole);
      const b = Math.max(0, Math.min(num(bevel, 0), h * 0.3, m * 0.5));
      let geo;
      if (b > 1e-6){
        geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(h - 2 * b, 1e-4), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: Math.max(1, Math.min(6, Math.round(num(bevelSegments, 2)))), curveSegments: 24 });
        geo.translate(0, 0, b - h / 2);
        const k = R / (R + b); geo.scale(k, k, 1);
      } else {
        geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 24 });
        geo.translate(0, 0, -h / 2);
      }
      geo.rotateX(-Math.PI / 2);
      return centerGeo(geo);
    },

    // پیچ شش‌گوش با واشر، نوک پخ‌دار و رزوهٔ مارپیچی؛ محور y
    bolt({ diameter = 0.08, length = 0, headHeight = 0, washer = true, thread = true } = {}){
      const d = num(diameter, 0.08); positive(d);
      const len = num(length, 0) > 0 ? length : d * 2.2;
      positive(len);
      const H = d * 0.12, head = num(headHeight, 0) > 0 ? headHeight : d * 0.42, tipH = d * 0.12;
      const parts = [];
      if (washer){
        const w = new THREE.CylinderGeometry(d * 0.62, d * 0.62, H, 24); w.translate(0, H / 2, 0); parts.push(w);
      }
      const hd = new THREE.CylinderGeometry(d * 0.5, d * 0.5, head, 6); hd.rotateY(Math.PI / 6); hd.translate(0, H + head / 2, 0); parts.push(hd);
      const shank = new THREE.CylinderGeometry(d * 0.29, d * 0.29, len, 20); shank.translate(0, H + head + len / 2, 0); parts.push(shank);
      const tip = new THREE.CylinderGeometry(d * 0.29, d * 0.2, tipH, 20); tip.translate(0, H + head + len + tipH / 2, 0); parts.push(tip);
      if (thread){
        const turns = Math.max(2, Math.min(40, Math.floor(len / (d * 0.35))));
        const n = Math.max(16, Math.min(720, Math.ceil(turns * 24)));
        const y0 = H + head + d * 0.22, span = Math.max(len - d * 0.4, 1e-4);
        const pts = [];
        for (let i = 0; i <= n; i++){
          const t = i / n, a = TAU * turns * t;
          pts.push(new THREE.Vector3(d * 0.30 * Math.cos(a), y0 + span * t, d * 0.30 * Math.sin(a)));
        }
        const tr = tubeAlong(pts, d * 0.022, 6, Math.min(720, n * 2));
        parts.push(tr);
      }
      return centerGeo(mergeGeos(parts));
    },

    // مهرهٔ شش‌گوش سوراخ‌دار؛ محور سوراخ y
    nut({ diameter = 0.1, height = 0 } = {}){
      const d = num(diameter, 0.1); positive(d);
      const h = num(height, 0) > 0 ? height : d * 0.45;
      positive(h);
      const shape = hexagonShape(d / 2);
      const hole = new THREE.Path(); hole.absarc(0, 0, d * 0.325, 0, TAU, true); shape.holes.push(hole);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 24 });
      geo.translate(0, 0, -h / 2);
      geo.rotateX(-Math.PI / 2);
      return centerGeo(geo);
    },

    // فنر سیمی هلیکال از توری سیم + کلاهک‌های کروی؛ محور y
    spring({ radius = 0.15, wireRadius = 0.015, height = 0.35, turns = 0 } = {}){
      const R = num(radius, 0.15), r = num(wireRadius, 0.015), h = num(height, 0.35);
      positive(R, r, h);
      if (r >= R * 0.95) throw new Error('ضخامت سیم فنر باید از شعاع فنر کمتر باشد');
      const T = num(turns, 0) > 0 ? turns : Math.max(3, Math.min(40, Math.round(h / Math.max(r * 5, 1e-6))));
      if (T > 80) throw new Error('تعداد دور فنر حداکثر ۸۰ باشد');
      const n = Math.max(16, Math.min(900, Math.ceil(T * 28)));
      const pts = helixPoints(R, h, T, n);
      return centerGeo(tubeAlong(pts, r, 10, Math.min(1000, n * 2)));
    },

    // لولهٔ خمیده روی مسیر Catmull-Rom از نقاط سه‌عددی + کلاهک‌ها
    pipe({ radius = 0.035, points = null, segments = 0 } = {}){
      const r = num(radius, 0.035); positive(r);
      const raw = (points && points.length ? points : [[-0.32, -0.05, 0], [-0.08, -0.05, 0], [0.14, -0.03, 0], [0.26, 0.08, 0], [0.26, 0.22, 0]])
        .map(p => new THREE.Vector3(p[0], p[1], p[2]));
      const pts = [raw[0]];
      for (let i = 1; i < raw.length; i++) if (raw[i].distanceTo(pts[pts.length - 1]) > 1e-5) pts.push(raw[i]);
      if (pts.length < 2) throw new Error('مسیر لوله باید دست‌کم دو نقطهٔ متفاوت داشته باشد');
      const segs = num(segments, 0) > 0 ? Math.round(segments) : Math.max(24, Math.min(500, pts.length * 24));
      return centerGeo(tubeAlong(pts, r, 14, segs));
    },

    // سطح چرخشی (لاته) از پروفیل [[r, y], ...] دور محور y
    surface({ points = null, segments = 64 } = {}){
      const raw = points && points.length ? points : [[0.03, 0], [0.16, 0], [0.2, 0.06], [0.13, 0.15], [0.07, 0.24], [0.1, 0.32], [0.15, 0.38], [0.13, 0.42], [0.05, 0.44]];
      const pts = raw.map(p => new THREE.Vector2(p[0], p[1]));
      if (pts.length < 2) throw new Error('پروفیل سطح باید دست‌کم دو نقطه داشته باشد');
      for (const p of pts) if (p.x < 0) throw new Error('شعاع در پروفیل نباید منفی باشد');
      if (!pts.some(p => p.x > 1e-5)) throw new Error('پروفیل باید دست‌کم یک شعاع بزرگ‌تر از صفر داشته باشد');
      const segs = Math.max(8, Math.min(256, Math.round(num(segments, 64))));
      const geo = new THREE.LatheGeometry(pts, segs);
      geo.computeVertexNormals();
      return centerGeo(geo);
    },

    // قوس با پایه‌های عمودی؛ دهانه در راستای x، عمق در z
    arch({ radius = 0.3, thickness = 0.1, depth = 0.2, legHeight = 0.3, segments = 48, bevel = 0, bevelSegments = 2 } = {}){
      const R = num(radius, 0.3), t = num(thickness, 0.1), dep = num(depth, 0.2), leg = num(legHeight, 0.3);
      positive(R, t, dep, leg);
      const Ro = R + t, Ri = R;
      const s = new THREE.Shape();
      s.moveTo(-Ro, -leg);
      s.lineTo(-Ro, 0);
      s.absarc(0, 0, Ro, Math.PI, 0, true);
      s.lineTo(Ro, -leg);
      s.lineTo(Ri, -leg);
      s.lineTo(Ri, 0);
      s.absarc(0, 0, Ri, 0, Math.PI, false);
      s.lineTo(-Ri, -leg);
      s.closePath();
      const b = Math.max(0, Math.min(num(bevel, 0), dep * 0.45, Ri * 0.3));
      const eo = { depth: Math.max(dep - 2 * b, 1e-4), curveSegments: Math.max(8, Math.min(128, Math.round(segments))), bevelEnabled: b > 1e-6 };
      if (b > 1e-6){ eo.bevelThickness = b; eo.bevelSize = b; eo.bevelSegments = Math.max(1, Math.min(6, Math.round(num(bevelSegments, 2)))); }
      const geo = new THREE.ExtrudeGeometry(s, eo);
      geo.translate(0, 0, b > 1e-6 ? b - dep / 2 : -dep / 2);
      return centerGeo(geo);
    },

    // سقف شیب‌دار دوقلو (gable) با آویز؛ تاج در راستای x، شیب در y
    gableRoof({ width = 0.8, depth = 0.6, height = 0.3, overhang = 0.05 } = {}){
      const w = num(width, 0.8), dep = num(depth, 0.6), h = num(height, 0.3);
      positive(w, dep, h);
      const ov = Math.max(0, num(overhang, 0.05));
      if (ov >= w / 2) throw new Error('آویز سقف خیلی زیاد است');
      const W = w / 2 + ov;
      const s = new THREE.Shape();
      s.moveTo(-W, 0); s.lineTo(W, 0); s.lineTo(0, h); s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: dep, bevelEnabled: false, curveSegments: 4 });
      geo.translate(0, 0, -dep / 2);
      return centerGeo(geo);
    },

    // صفحهٔ سوراخ‌دار؛ صفحه در صفحهٔ xz با ضخامت در y
    perforatedPlate({ width = 0.5, depth = 0.5, thickness = 0.02, holeDiameter = 0.015, pitch = 0.05, pattern = 'grid', bevel = 0, bevelSegments = 2 } = {}){
      const w = num(width, 0.5), dep = num(depth, 0.5), t = num(thickness, 0.02);
      positive(w, dep, t);
      const p = num(pitch, 0.05);
      const r = num(holeDiameter, 0) > 0 ? holeDiameter / 2 : p * 0.3;
      positive(r);
      if (r * 2 >= p) throw new Error('قطر سوراخ باید از گام سوراخ‌ها کمتر باشد');
      const margin = r + Math.min(w, dep) * 0.04;
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -dep / 2); shape.lineTo(w / 2, -dep / 2); shape.lineTo(w / 2, dep / 2); shape.lineTo(-w / 2, dep / 2); shape.closePath();
      const hex = pattern === 'hex' || pattern === 'شش‌گوش';
      const rowStep = hex ? p * Math.sqrt(3) / 2 : p;
      let holes = 0;
      for (let row = 0; ; row++){
        const y = -dep / 2 + margin + row * rowStep;
        if (y > dep / 2 - margin) break;
        const off = hex && row % 2 ? p / 2 : 0;
        for (let col = 0; ; col++){
          const x = -w / 2 + margin + off + col * p;
          if (x > w / 2 - margin) break;
          const hole = new THREE.Path(); hole.absarc(x, y, r, 0, TAU, true); shape.holes.push(hole);
          holes++;
          if (holes > 400) throw new Error('تعداد سوراخ‌ها خیلی زیاد شد؛ گام را بزرگ‌تر کن');
        }
      }
      if (!holes) throw new Error('صفحه برای این سوراخ و گام خیلی کوچک است');
      const b = Math.max(0, Math.min(num(bevel, 0), t * 0.45, r * 0.5));
      let geo;
      if (b > 1e-6){
        geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(t - 2 * b, 1e-4), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: Math.max(1, Math.min(6, Math.round(num(bevelSegments, 2)))), curveSegments: 12 });
        geo.translate(0, 0, b - t / 2);
      } else {
        geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 12 });
        geo.translate(0, 0, -t / 2);
      }
      geo.rotateX(-Math.PI / 2);
      return centerGeo(geo);
    }

  };

  return shapes;
}
