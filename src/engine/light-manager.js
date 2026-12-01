import { THREE } from './three-setup.js';

/**
 * Spatial Light Pool Manager
 *
 * In Three.js forward rendering, every active PointLight in a scene adds a full PBR
 * lighting evaluation to every pixel of every MeshStandardMaterial/MeshPhysicalMaterial.
 * The pizzeria has 25+ room lights spread across a huge building — most are behind walls
 * 30–80 meters away from the player.
 *
 * LightManager replaces 25+ static GPU PointLights with a fixed pool of N reusable GPU
 * PointLights (ZERO shader recompilations when walking between rooms!) and dynamically
 * assigns the N nearest/brightest active room lights around the active camera each frame,
 * with smooth distance fade so lights never pop.
 */

// Modern Three.js (r155+) uses physical candela units for PointLight/SpotLight with decay > 0,
// which is ~PI dimmer than legacy r128 intensities. We calibrate cleanly here so every room
// retains its warm, readable horror atmosphere under ACESFilmic tone mapping.
export const PHYSICAL_LIGHT_SCALE = 2.6;

export class LightManager {
  constructor(scene, maxPoolSize = 8) {
    this.scene = scene;
    this.maxPoolSize = maxPoolSize;
    this.budget = maxPoolSize;
    this.pool = [];
    this.virtualLights = [];
    this.activeCount = 0;

    for (let i = 0; i < maxPoolSize; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 12, 1.5);
      pl.visible = true; // Keep visible=true with intensity=0 so shaders NEVER recompile!
      pl.castShadow = false;
      scene.add(pl);
      this.pool.push(pl);
    }
  }

  /**
   * Adjusts active light budget based on graphics tier without recompiling shaders.
   */
  setBudget(count) {
    this.budget = Math.max(1, Math.min(this.maxPoolSize, count));
  }

  /**
   * Captures existing non-camera PointLights already added to `scene` (from `Lt` dictionary)
   * and converts them into lightweight virtual lights managed by the spatial pool.
   * Preserves the exact `Lt[key]` API (intensity, color, position, distance, decay, visible, userData)!
   */
  captureScenePointLights(Lt, minorKeys = []) {
    const minorSet = new Set(minorKeys);
    for (const [key, obj] of Object.entries(Lt)) {
      if (!obj || !obj.isPointLight) continue;
      // Skip camera-attached lights (like jumpscare light Lt.js) and sky lights (huge range)
      if (obj.parent !== this.scene) continue;
      if (key === 'sky1' || key === 'sky2') {
        obj.intensity *= PHYSICAL_LIGHT_SCALE;
        continue;
      }

      // Remove real GPU PointLight from scene and wrap its state as a virtual light
      this.scene.remove(obj);
      const vlight = {
        key,
        isPointLight: true,
        isVirtualLight: true,
        color: obj.color.clone(),
        intensity: obj.intensity,
        distance: obj.distance || 14,
        decay: obj.decay || 1.5,
        position: obj.position.clone(),
        visible: obj.visible !== false,
        minor: minorSet.has(key),
        userData: obj.userData || {},
      };
      Lt[key] = vlight;
      this.virtualLights.push(vlight);
    }

    // Calibrate SpotLights in Lt (stage, doorL, doorR, flash) for modern Three.js physical units
    for (const [key, obj] of Object.entries(Lt)) {
      if (obj && obj.isSpotLight && !obj.userData._calibrated) {
        obj.userData._calibrated = true;
        obj.userData._baseScale = PHYSICAL_LIGHT_SCALE;
      }
    }
  }

  /**
   * Updates the fixed GPU PointLight pool based on the active camera position.
   */
  update(activeCamera, allowMinor = true) {
    if (!activeCamera) return;
    const cx = activeCamera.position.x;
    const cy = activeCamera.position.y;
    const cz = activeCamera.position.z;

    // Score & pick top `budget` lights by proximity and effective brightness
    const candidates = [];
    for (let i = 0; i < this.virtualLights.length; i++) {
      const vl = this.virtualLights[i];
      if (!vl.visible || vl.intensity <= 0.005) continue;
      if (!allowMinor && vl.minor) continue;

      const dx = vl.position.x - cx;
      const dy = vl.position.y - cy;
      const dz = vl.position.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      const maxRange = (vl.distance || 14) + 22;
      if (distSq > maxRange * maxRange) continue;

      // Smooth fade over the last 6 meters of cull range so lights never pop
      const dist = Math.sqrt(distSq);
      const fadeStart = maxRange - 6;
      const fade = dist > fadeStart ? Math.max(0, 1 - (dist - fadeStart) / 6) : 1;
      const score = (vl.intensity * fade) / (1 + distSq * 0.025);
      candidates.push({ vl, score, fade });
    }

    candidates.sort((a, b) => b.score - a.score);

    const limit = Math.min(this.budget, candidates.length);
    this.activeCount = limit;

    for (let i = 0; i < this.maxPoolSize; i++) {
      const slot = this.pool[i];
      if (i < limit) {
        const { vl, fade } = candidates[i];
        slot.color.copy(vl.color);
        slot.position.copy(vl.position);
        slot.distance = vl.distance;
        slot.decay = vl.decay;
        slot.intensity = vl.intensity * fade * PHYSICAL_LIGHT_SCALE;
      } else {
        slot.intensity = 0;
      }
    }
  }
}
