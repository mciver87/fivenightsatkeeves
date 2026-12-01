import {
  THREE,
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  ShaderPass,
  OutputPass,
  createPizzeriaEnvironment,
  configureRenderer,
} from './three-setup.js';
import { PHYSICAL_LIGHT_SCALE } from './light-manager.js';

/**
 * Custom lightweight Atmospheric Horror Post-FX Shader:
 * - Subtle cinematic vignette (tightens slightly during chases)
 * - Gentle organic film grain (animated)
 * - Dynamic subtle chromatic aberration when danger/chase intensity > 0
 */
const HorrorAtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.022 },
    uChromatic: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uChromatic;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      vec3 col;
      if (uChromatic > 0.0001) {
        vec2 offset = centered * uChromatic * dist;
        col.r = texture2D(tDiffuse, vUv + offset).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - offset).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Smooth cinematic vignette
      float vig = smoothstep(0.95, 0.35, dist * (1.0 + uVignette));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Subtle animated film grain
      if (uGrain > 0.0001) {
        float g = (rand(vUv * 512.0 + fract(uTime * 17.3)) - 0.5) * uGrain;
        col += g;
      }

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

/**
 * Quality tiers (resolved from user mode + auto-scaler level):
 *  - ultra:  DPR up to 2.0, MSAA 4x HDR Bloom + Horror PostFX, 8 room lights, 2048/1024 shadows
 *  - high:   DPR up to 1.5, MSAA 4x HDR Bloom + Horror PostFX, 6 room lights, 1024/1024 shadows
 *  - medium: DPR up to 1.15, no bloom/postfx, 4 room lights, 512 shadows
 *  - low:    DPR up to 0.75, no bloom/postfx, 2 room lights, no shadows
 */
const TIER_CONFIG = {
  ultra: { maxDpr: 2.0, pixelBudget: 3.7e6, lights: 8, postfx: true, msaa: 4, shadows: true, flashShadow: 1024, sunShadow: 2048 },
  high: { maxDpr: 1.5, pixelBudget: 2.2e6, lights: 6, postfx: true, msaa: 4, shadows: true, flashShadow: 1024, sunShadow: 1024 },
  medium: { maxDpr: 1.15, pixelBudget: 1.6e6, lights: 4, postfx: false, msaa: 0, shadows: true, flashShadow: 512, sunShadow: 512 },
  low: { maxDpr: 0.75, pixelBudget: 1.0e6, lights: 2, postfx: false, msaa: 0, shadows: false, flashShadow: 0, sunShadow: 0 },
};

const AUTO_LEVEL_TO_TIER = ['high', 'medium', 'medium', 'low'];

export class GraphicsEngine {
  constructor() {
    this.mode = 'auto';
    try {
      const saved = localStorage.getItem('keevys_gfx');
      if (saved && ['auto', 'ultra', 'high', 'medium', 'low'].includes(saved)) this.mode = saved;
    } catch {}

    this.gpu = this._detectGPU();
    this.autoLevel = this.gpu.software ? 3 : 0;

    this.renderer = null;
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.fxPass = null;
    this.outputPass = null;
    this.composerFailed = false;
    this.pizzeriaEnv = null;

    this.shadowsEnabled = null;
    this.lastShadowSize = 0;

    // Auto-scaler telemetry
    this.frames = 0;
    this.winStart = 0;
    this.lastFrame = 0;
    this.slowWins = 0;
    this.fastWins = 0;
    this.currentFps = 60;
    this.currentFrameMs = 16.6;

    // F3 performance overlay
    this.hudEl = null;
    this.hudVisible = false;
    this.hudLastUpdate = 0;

    // Chase/danger intensity for subtle chromatic aberration (0..1)
    this.dangerLevel = 0;

    this._initF3Toggle();
  }

  _detectGPU() {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2', { powerPreference: 'high-performance' }) ||
                 c.getContext('webgl', { powerPreference: 'high-performance' });
      if (!gl) return { name: 'WebGL unavailable', software: true, webgl2: false };
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      const webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return {
        name,
        webgl2,
        software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name),
      };
    } catch {
      return { name: 'unknown', software: false, webgl2: false };
    }
  }

  getTierName() {
    if (this.gpu.software) return 'low';
    if (this.mode === 'auto') return AUTO_LEVEL_TO_TIER[this.autoLevel] || 'low';
    return TIER_CONFIG[this.mode] ? this.mode : 'high';
  }

  getTier() {
    return TIER_CONFIG[this.getTierName()];
  }

  getPixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const tier = this.getTier();
    const budgetPr = Math.sqrt(tier.pixelBudget / Math.max(1, window.innerWidth * window.innerHeight));
    return Math.max(0.5, Math.min(dpr, tier.maxDpr, budgetPr));
  }

  wantAntialias() {
    if (this.gpu.software || this.mode === 'low') return false;
    if (this.mode === 'ultra' || this.mode === 'high') return true;
    const dpr = window.devicePixelRatio || 1;
    return window.innerWidth * window.innerHeight * dpr * dpr <= 2.6e6;
  }

  isFancy() {
    return !this.gpu.software && this.getTier().postfx;
  }

  fewLights() {
    return this.getTier().lights <= 2;
  }

  attachRenderer(renderer, scene) {
    this.renderer = renderer;
    configureRenderer(renderer, 1.12);

    // Generate subtle indoor PMREM environment map for metallic reflections
    if (!this.pizzeriaEnv) {
      try {
        this.pizzeriaEnv = createPizzeriaEnvironment(renderer);
      } catch (e) {
        console.warn('PMREM env unavailable', e);
      }
    }
    if (scene && this.pizzeriaEnv && !scene.environment) {
      scene.environment = this.pizzeriaEnv;
      if ('environmentIntensity' in scene) scene.environmentIntensity = 0.45;
    }
  }

  ensureComposer(scene, camera) {
    if (this.composer || this.composerFailed || !this.renderer) return this.composer;
    try {
      const pr = this.renderer.getPixelRatio();
      const w = window.innerWidth;
      const h = window.innerHeight;
      const tier = this.getTier();

      const rtOpts = {
        type: THREE.HalfFloatType,
        samples: this.renderer.capabilities.isWebGL2 ? tier.msaa : 0,
      };
      const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w * pr)), Math.max(1, Math.floor(h * pr)), rtOpts);
      this.composer = new EffectComposer(this.renderer, rt);
      this.renderPass = new RenderPass(scene, camera);
      this.composer.addPass(this.renderPass);

      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.42, 0.72);
      this.composer.addPass(this.bloomPass);

      this.fxPass = new ShaderPass(HorrorAtmosphereShader);
      this.composer.addPass(this.fxPass);

      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);

      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    } catch (e) {
      console.warn('Post-processing composer unavailable, falling back to direct render', e);
      this.composer = null;
      this.composerFailed = true;
    }
    return this.composer;
  }

  resize() {
    if (!this.renderer) return;
    const pr = this.getPixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
  }

  apply(ctx) {
    if (!this.renderer) return;
    this.resize();
    const tier = this.getTier();

    if (ctx.lightManager) {
      ctx.lightManager.setBudget(tier.lights);
    }
    const few = this.fewLights();
    if (ctx.muzzleLight) ctx.muzzleLight.visible = !few;
    if (ctx.lobbyScene) ctx.lobbyScene.traverse((o) => { if (o.isPointLight && o.userData.minor) o.visible = !few; });
    if (ctx.caveScene) ctx.caveScene.traverse((o) => { if (o.isPointLight && o.userData.minor) o.visible = !few; });
    this.syncShadows(ctx);
  }

  /**
   * Smart Shadow Pipeline:
   * - Only enables shadow maps when tier supports shadows.
   * - Automatically disables flashlight shadow casting when flashlight is OFF (zero wasted GPU shadow pass!).
   * - Automatically disables sun shadow casting when indoors (intensity <= 0.01).
   * - Never forces floor/ceiling/tiny props to cast shadows.
   */
  syncShadows(ctx) {
    if (!this.renderer) return;
    const tier = this.getTier();
    const want = tier.shadows;

    if (want !== this.shadowsEnabled || tier.flashShadow !== this.lastShadowSize) {
      this.shadowsEnabled = want;
      this.lastShadowSize = tier.flashShadow;
      this.renderer.shadowMap.enabled = want;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      if (ctx.Lt && ctx.Lt.flash) {
        const f = ctx.Lt.flash;
        f.shadow.mapSize.set(tier.flashShadow || 512, tier.flashShadow || 512);
        f.shadow.bias = -0.0005;
        f.shadow.normalBias = 0.025;
        f.shadow.camera.near = 0.25;
        f.shadow.camera.far = 24;
        if (f.shadow.map) { f.shadow.map.dispose(); f.shadow.map = null; }
      }
      if (ctx.SKYW && ctx.SKYW.sun) {
        const s = ctx.SKYW.sun;
        s.shadow.mapSize.set(tier.sunShadow || 512, tier.sunShadow || 512);
        const sc = s.shadow.camera;
        sc.left = sc.bottom = -90;
        sc.right = sc.top = 90;
        sc.near = 10;
        sc.far = 320;
        sc.updateProjectionMatrix();
        s.shadow.bias = -0.0008;
        s.shadow.normalBias = 0.05;
        if (s.shadow.map) { s.shadow.map.dispose(); s.shadow.map = null; }
      }
    }

    // Zero-cost idle shadows: only cast when light is actually emitting!
    if (ctx.Lt && ctx.Lt.flash) {
      ctx.Lt.flash.castShadow = want && ctx.Lt.flash.intensity > 0.02;
    }
    if (ctx.SKYW && ctx.SKYW.sun) {
      ctx.SKYW.sun.castShadow = want && ctx.SKYW.sun.intensity > 0.02;
    }
  }

  /**
   * Marks only major objects (animatronics, walls, doors, players, giants) as shadow casters,
   * and floors/walls/props as shadow receivers. Much faster than casting shadows on every tiny mesh.
   */
  markSelectiveShadows(scene, camera, wallMesh, doors, chars) {
    if (camera) {
      camera.traverse((o) => {
        if (!o.isLight) {
          o.castShadow = false;
          o.userData.noShadow = true;
        }
      });
    }
    if (wallMesh) {
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
    }
    if (doors) {
      for (const s of ['l', 'r']) {
        if (doors[s] && doors[s].mesh) {
          doors[s].mesh.castShadow = true;
          doors[s].mesh.receiveShadow = true;
        }
      }
    }
    if (chars) {
      for (const ch of Object.values(chars)) {
        if (ch && ch.model) {
          ch.model.traverse((o) => {
            if (o.isMesh && !o.userData.noShadow) {
              o.castShadow = true;
              o.receiveShadow = true;
            }
          });
        }
      }
    }
    if (scene) {
      scene.traverse((o) => {
        if ((o.isMesh || o.isInstancedMesh) && !o.userData.noShadow) {
          const m = o.material;
          if (m && !m.isMeshBasicMaterial && !m.isShaderMaterial && !(m.transparent && m.opacity < 0.5)) {
            o.receiveShadow = true;
          }
        }
      });
    }
  }

  render(targetScene, targetCamera, ctx = {}) {
    if (!this.renderer || !targetScene || !targetCamera) return;

    // Update spatial light pool for the active camera when rendering main scene
    if (ctx.lightManager && targetScene === ctx.mainScene) {
      ctx.lightManager.update(targetCamera, !this.fewLights());
    }

    // Calibrate SpotLight intensities (flash, doorL, doorR, stage) smoothly
    if (ctx.Lt) {
      for (const k of ['flash', 'doorL', 'doorR', 'stage']) {
        const l = ctx.Lt[k];
        if (l && l.isSpotLight && l.userData && l.userData._baseScale) {
          // Game code sets legacy r128 intensity each frame in updateLights(); scale for physical Three.js
          if (l.userData._lastRaw !== l.intensity) {
            l.intensity *= PHYSICAL_LIGHT_SCALE;
            l.userData._lastRaw = l.intensity;
          }
        }
      }
    }

    this.syncShadows(ctx);

    // Swap scene environment cleanly between indoor pizzeria IBL and sky IBL
    const isSky = !!(ctx.isSky && targetScene === ctx.mainScene);
    if (targetScene === ctx.mainScene) {
      if (isSky && ctx.SKYW && ctx.SKYW.env) {
        if (targetScene.environment !== ctx.SKYW.env) targetScene.environment = ctx.SKYW.env;
        if ('environmentIntensity' in targetScene) targetScene.environmentIntensity = 0.85;
      } else if (this.pizzeriaEnv) {
        if (targetScene.environment !== this.pizzeriaEnv) targetScene.environment = this.pizzeriaEnv;
        if ('environmentIntensity' in targetScene) targetScene.environmentIntensity = 0.45;
      }
    }

    if (this.isFancy() && this.ensureComposer(targetScene, targetCamera)) {
      this.renderPass.scene = targetScene;
      this.renderPass.camera = targetCamera;

      const isPlay = targetScene === ctx.playScene;
      this.bloomPass.threshold = isSky ? 0.92 : isPlay ? 0.78 : 0.72;
      this.bloomPass.strength = isSky ? 0.32 : isPlay ? 0.35 : 0.55;
      this.bloomPass.radius = isSky ? 0.45 : 0.42;

      if (this.fxPass) {
        this.fxPass.uniforms.uTime.value = performance.now() * 0.001;
        this.fxPass.uniforms.uVignette.value = isSky ? 0.14 : (0.28 + this.dangerLevel * 0.24);
        this.fxPass.uniforms.uGrain.value = isSky ? 0.008 : 0.022;
        this.fxPass.uniforms.uChromatic.value = this.dangerLevel * 0.006;
      }

      try {
        this.composer.render();
        this._updateHud(ctx);
        return;
      } catch (e) {
        console.warn('Composer render failed, falling back to direct render', e);
        this.composerFailed = true;
        this.composer = null;
      }
    }

    this.renderer.render(targetScene, targetCamera);
    this._updateHud(ctx);
  }

  monitor(active, onLevelChange) {
    const now = performance.now();
    if (this.lastFrame) {
      const dt = now - this.lastFrame;
      if (dt > 0 && dt < 500) {
        this.currentFrameMs = this.currentFrameMs * 0.9 + dt * 0.1;
      }
    }

    if (!this.winStart || now - this.lastFrame > 500) {
      this.winStart = now;
      this.frames = 0;
      this.lastFrame = now;
      return;
    }
    this.lastFrame = now;
    this.frames++;

    if (now - this.winStart < 2000) return;
    const fps = (this.frames * 1000) / (now - this.winStart);
    this.currentFps = Math.round(fps);
    this.winStart = now;
    this.frames = 0;

    if (this.mode !== 'auto' || !active || this.gpu.software) return;

    if (fps < 42 && this.autoLevel < 3) {
      this.fastWins = 0;
      if (++this.slowWins >= 2) {
        this.slowWins = 0;
        this.autoLevel++;
        onLevelChange?.('down');
      }
    } else if (fps > 57 && this.autoLevel > 0) {
      this.slowWins = 0;
      if (++this.fastWins >= 4) {
        this.fastWins = 0;
        this.autoLevel--;
        onLevelChange?.('up');
      }
    } else {
      this.slowWins = 0;
      this.fastWins = 0;
    }
  }

  cycleMode() {
    const order = ['auto', 'ultra', 'high', 'medium', 'low'];
    const idx = order.indexOf(this.mode);
    this.mode = order[(idx + 1) % order.length];
    try {
      localStorage.setItem('keevys_gfx', this.mode);
    } catch {}
    this.autoLevel = this.gpu.software ? 3 : 0;
    return this.mode;
  }

  label() {
    const labels = {
      auto: 'AUTO',
      ultra: 'ULTRA',
      high: 'HIGH',
      medium: 'MEDIUM',
      low: 'LOW (smoothest)',
    };
    return '⚙️ GRAPHICS: ' + (labels[this.mode] || 'AUTO');
  }

  _initF3Toggle() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.hudVisible = !this.hudVisible;
        if (this.hudEl) this.hudEl.style.display = this.hudVisible ? 'block' : 'none';
      }
    });
  }

  _updateHud(ctx) {
    if (!this.hudVisible || !this.renderer) return;
    const now = performance.now();
    if (now - this.hudLastUpdate < 250) return;
    this.hudLastUpdate = now;

    if (!this.hudEl) {
      const el = document.createElement('div');
      el.id = 'perf-hud';
      el.style.cssText =
        'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:9999;pointer-events:none;' +
        'background:rgba(6,10,14,0.82);border:1px solid #2b4;color:#8f8;font:11px/1.45 "Courier New",monospace;' +
        'padding:6px 10px;border-radius:4px;white-space:pre;text-shadow:0 1px 2px #000;';
      document.body.appendChild(el);
      this.hudEl = el;
    }
    const info = this.renderer.info;
    const lights = ctx.lightManager ? `${ctx.lightManager.activeCount}/${ctx.lightManager.virtualLights.length}` : '-';
    const pr = this.renderer.getPixelRatio().toFixed(2);
    this.hudEl.textContent =
      `FPS: ${this.currentFps} (${this.currentFrameMs.toFixed(1)} ms) | Tier: ${this.getTierName().toUpperCase()} (${this.mode})\n` +
      `Draws: ${info.render.calls} | Tris: ${(info.render.triangles / 1000).toFixed(1)}k | Geos: ${info.memory.geometries} | Tex: ${info.memory.textures}\n` +
      `Lights: ${lights} | PR: ${pr}x | PostFX: ${this.isFancy() ? 'ON' : 'OFF'} | Shadows: ${this.shadowsEnabled ? 'ON' : 'OFF'} [F3]`;
  }
}

export const gfxEngine = new GraphicsEngine();
