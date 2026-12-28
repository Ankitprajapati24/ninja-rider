import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

const MAX_SHARP = 4;

// Streaks the background outward from the rider at a gallop. An oval around each horse stays sharp.
// uSharp: screen centre x, y and height of each horse; unused ones sit far off screen.
const SPEED_BLUR = {
  uniforms: { tDiffuse: { value: null }, uSharp: { value: Array.from({ length: MAX_SHARP }, () => new THREE.Vector3()) }, uAspect: { value: 1 }, uAmount: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uSharp[${MAX_SHARP}]; uniform float uAspect, uAmount; varying vec2 vUv;
    void main() {
      vec2 away = vUv - uSharp[0].xy;
      float k = uAmount;
      for (int i = 0; i < ${MAX_SHARP}; i++) {
        vec2 d = (vUv - uSharp[i].xy) * vec2(uAspect, 0.72);
        k *= smoothstep(1.0, 2.2, length(d) / uSharp[i].z);
      }
      // a different start for each pixel turns the steps between samples into fine grain
      float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      vec3 c = vec3(0.0);
      if (k < 0.0005) c = texture2D(tDiffuse, vUv).rgb;
      else for (int i = 0; i < 9; i++) c += texture2D(tDiffuse, vUv - away * k * ((float(i) + jitter) / 9.0)).rgb / 9.0;
      // a little colour contrast, and darker corners that lead the eye to the rider
      float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(grey), c, 1.12), 0.0);
      vec2 edge = vUv - 0.5;
      gl_FragColor = vec4(c * (1.0 - 0.4 * smoothstep(0.18, 0.62, dot(edge, edge) * 1.3)), 1.0);
    }`,
};

export function createPost(renderer, scene, camera, phone) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: phone ? 0 : 2 });
  const composer = new EffectComposer(renderer, target);
  const blur = new ShaderPass(SPEED_BLUR);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.4, 1.1);
  // glow is soft anyway, so half resolution looks the same and costs a quarter
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => setBloomSize(Math.ceil(w / 2), Math.ceil(h / 2));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(blur);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let blurOn = true;

  return {
    setSize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
      blur.uniforms.uAspect.value = w / h;
    },
    setBlur(on) { blurOn = on; },
    setBloom(on) { bloom.enabled = on; },
    // speed: 0 still .. 1 full gallop; horses: the player first, then rivals, as { x, y, z, ground }
    render(speed, horses) {
      const amount = blurOn && speed > 0.02 ? speed * 0.032 : 0;
      blur.uniforms.uAmount.value = amount;
      if (amount > 0) {
        blur.uniforms.uSharp.value.forEach((spot, i) => {
          const horse = horses[i];
          if (!horse) return spot.set(9, 9, 0.01);
          _v.set(horse.x, horse.ground + horse.y + 1.5, horse.z).project(camera);
          _w.set(horse.x, horse.ground + horse.y + 3, horse.z).project(camera);
          if (_v.z > 1) return spot.set(9, 9, 0.01); // behind the camera
          spot.set(_v.x / 2 + 0.5, _v.y / 2 + 0.5, Math.max(0.03, Math.abs(_w.y - _v.y) / 2));
        });
      }
      composer.render();
    },
  };
}
