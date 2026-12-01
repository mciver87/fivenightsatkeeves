import * as THREE_NS from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Peer } from 'peerjs';

// Build a mutable THREE facade that includes post-processing classes and r128 compatibility aliases
// so existing game code continues to work seamlessly on modern Three.js (r172+).
const THREE = Object.assign({}, THREE_NS, {
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  ShaderPass,
  OutputPass,
  // r128 compatibility aliases
  sRGBEncoding: THREE_NS.SRGBColorSpace,
  LinearEncoding: THREE_NS.LinearSRGBColorSpace,
});

// Expose globally for any legacy references or devtools inspection
window.THREE = THREE;
window.Peer = Peer;

/**
 * Generates a subtle, moody indoor pizzeria PMREM environment map so metallic
 * surfaces (animatronic endoskeletons, chrome doors, brass statues, arcade bezels)
 * catch realistic specular reflections without washing out the horror darkness.
 */
export function createPizzeriaEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x090b12);

  // Subtle warm ceiling strip lights (fluorescent / pizzeria glow)
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffd2a0 });
  const coolMat = new THREE.MeshBasicMaterial({ color: 0x5577bb });
  const neonMat = new THREE.MeshBasicMaterial({ color: 0xcc3377 });

  const strips = [
    [0, 6, 0, 5, 0.2, 1.2, warmMat],
    [-6, 5.5, -5, 3, 0.2, 1.0, coolMat],
    [6, 5.5, 5, 3, 0.2, 1.0, neonMat],
    [0, -4, 0, 14, 0.2, 14, new THREE.MeshBasicMaterial({ color: 0x101218 })],
  ];
  for (const [x, y, z, w, h, d, mat] of strips) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    envScene.add(m);
  }

  const rt = pmrem.fromScene(envScene, 0.04, 0.1, 40);
  pmrem.dispose();
  // Dispose temporary env geometries/materials
  envScene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  return rt.texture;
}

/**
 * Configures a WebGLRenderer with modern color management and ACESFilmic tone mapping.
 */
export function configureRenderer(renderer, exposure = 1.12) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  return renderer;
}

export { THREE, Peer, EffectComposer, RenderPass, UnrealBloomPass, ShaderPass, OutputPass };
