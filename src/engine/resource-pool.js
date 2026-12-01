import { THREE } from './three-setup.js';

/**
 * Cached geometry pool.
 * Dramatically cuts GPU buffer allocations & VRAM by sharing identical BufferGeometries
 * across props, animatronics, rooms, and avatars.
 */
const geoCache = new Map();
let geoHits = 0;
let geoMisses = 0;

function cachedGeo(key, factory) {
  let g = geoCache.get(key);
  if (g) {
    geoHits++;
    return g;
  }
  geoMisses++;
  g = factory();
  geoCache.set(key, g);
  return g;
}

export const G = {
  box: (w, h, d) =>
    cachedGeo(`b:${+w.toFixed(4)},${+h.toFixed(4)},${+d.toFixed(4)}`, () => new THREE.BoxGeometry(w, h, d)),
  sph: (r, s = 16) => {
    const segH = Math.max(8, (s * 0.75) | 0);
    return cachedGeo(`s:${+r.toFixed(4)},${s},${segH}`, () => new THREE.SphereGeometry(r, s, segH));
  },
  cyl: (a, b, h, s = 14) =>
    cachedGeo(
      `c:${+a.toFixed(4)},${+b.toFixed(4)},${+h.toFixed(4)},${s}`,
      () => new THREE.CylinderGeometry(a, b, h, s)
    ),
  cone: (r, h, s = 12) =>
    cachedGeo(`k:${+r.toFixed(4)},${+h.toFixed(4)},${s}`, () => new THREE.ConeGeometry(r, h, s)),
};

export function getPoolStats() {
  return {
    cachedGeometries: geoCache.size,
    hits: geoHits,
    misses: geoMisses,
  };
}

let maxAniso = 8;
export function setMaxAnisotropy(renderer) {
  if (renderer && renderer.capabilities) {
    maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
  }
}

/**
 * Procedural CanvasTexture factory with proper sRGB color space and GPU-capped anisotropy.
 */
export function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

/**
 * Freezes matrixAutoUpdate on static meshes in the scene after world construction,
 * avoiding thousands of redundant matrix recomputations every frame.
 * Objects flagged with userData.dynamic = true (or inside dynamicRoots) remain dynamic.
 */
export function freezeStaticWorld(root, dynamicRoots = []) {
  const dynSet = new Set(dynamicRoots.filter(Boolean));
  const isUnderDynamic = (obj) => {
    let cur = obj;
    while (cur) {
      if (dynSet.has(cur) || (cur.userData && cur.userData.dynamic)) return true;
      cur = cur.parent;
    }
    return false;
  };

  let frozen = 0;
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (obj === root) return;
    if (obj.isCamera || obj.isLight) return;
    if (isUnderDynamic(obj)) return;
    if (obj.isMesh || obj.isInstancedMesh) {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
      frozen++;
    }
  });
  return frozen;
}

/**
 * Builds all dining room tables, legs, party hats, and plates as 4 InstancedMesh draw calls
 * instead of ~200+ individual Mesh draw calls.
 */
export function buildInstancedDiningTables(grid, GW, GH, cc, clothTex, scene, M) {
  const tableCoords = [];
  for (let r = 0; r < GH; r++) {
    for (let c = 0; c < GW; c++) {
      if (grid[r][c] === 4) tableCoords.push([c, r]);
    }
  }
  const n = tableCoords.length;
  if (!n) return;

  const topMat = M(0xffffff, { map: clothTex, roughness: 0.88, metalness: 0.02 });
  const legMat = M(0x333333, { roughness: 0.6, metalness: 0.5 });
  const hatMat = M(0xffffff, { roughness: 0.65, metalness: 0.05 });
  const plateMat = M(0xeeeeee, { roughness: 0.35, metalness: 0.05 });

  const tops = new THREE.InstancedMesh(G.box(1.7, 0.06, 1.7), topMat, n);
  const legs = new THREE.InstancedMesh(G.cyl(0.08, 0.12, 0.74, 8), legMat, n);
  const hats = new THREE.InstancedMesh(G.cone(0.08, 0.22, 10), hatMat, n * 3);
  const plates = new THREE.InstancedMesh(G.cyl(0.14, 0.14, 0.02, 12), plateMat, n * 3);

  tops.receiveShadow = true;
  tops.castShadow = true;
  legs.receiveShadow = true;
  hats.userData.noShadow = true;
  plates.userData.noShadow = true;

  const hatCols = [0xff3366, 0x33ccff, 0xffcc00, 0x66ff66];
  const mtx = new THREE.Matrix4();
  const col = new THREE.Color();

  let hi = 0;
  tableCoords.forEach(([c, r], i) => {
    const tx = cc(c);
    const tz = cc(r);
    mtx.makeTranslation(tx, 0.76, tz);
    tops.setMatrixAt(i, mtx);
    mtx.makeTranslation(tx, 0.37, tz);
    legs.setMatrixAt(i, mtx);

    for (let k = 0; k < 3; k++) {
      const hx = tx + (Math.random() - 0.5) * 1.1;
      const hz = tz + (Math.random() - 0.5) * 1.1;
      mtx.makeTranslation(hx, 0.9, hz);
      hats.setMatrixAt(hi, mtx);
      hats.setColorAt(hi, col.setHex(hatCols[(Math.random() * 4) | 0]));
      mtx.makeTranslation(hx + 0.15, 0.8, hz);
      plates.setMatrixAt(hi, mtx);
      hi++;
    }
  });

  tops.instanceMatrix.needsUpdate = true;
  legs.instanceMatrix.needsUpdate = true;
  hats.instanceMatrix.needsUpdate = true;
  if (hats.instanceColor) hats.instanceColor.needsUpdate = true;
  plates.instanceMatrix.needsUpdate = true;

  scene.add(tops, legs, hats, plates);
}
