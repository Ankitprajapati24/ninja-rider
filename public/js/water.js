import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { WATER_Y } from './land.js';

const SPAN = 440;

// Moving ripples bend a mirror image of the world; the water is clearer when you look straight down.
const WATER_SHADER = {
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uMirror: { value: 1 }, uRain: { value: 0 },
    uSky: { value: new THREE.Color() }, uFog: { value: new THREE.Color() } },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vWorld;
    void main() {
      vMirror = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uMirror, uRain; uniform vec3 uSky, uFog; varying vec4 vMirror; varying vec3 vWorld;
    // slope of a few crossing waves
    vec2 wave(vec2 p, vec2 dir, float size, float speed) { return dir * cos(dot(p, dir) * size + uTime * speed); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
    void main() {
      vec2 p = vWorld.xz;
      float far = distance(cameraPosition, vWorld);
      vec2 n = wave(p, vec2(0.8, 0.6), 0.7, 1.1) * 0.5 + wave(p, vec2(-0.5, 0.86), 1.3, 1.6) * 0.35
             + wave(p, vec2(0.97, -0.26), 2.9, 2.4) * 0.2 + wave(p + n0(p), vec2(-0.2, -0.98), 5.3, 3.1) * 0.12;
      n *= 0.09 / (1.0 + far * 0.012);
      vec3 view = normalize(cameraPosition - vWorld), normal = normalize(vec3(n.x, 1.0, n.y));
      float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(view, normal), 0.0), 4.0);
      vec3 mirror = mix(uSky, min(texture2D(tDiffuse, vMirror.xy / vMirror.w + n * 0.55).rgb, vec3(3.0)), uMirror);
      // rings where rain lands
      vec2 cell = floor(p * 1.4), spot = fract(p * 1.4) - 0.5;
      float age = fract(uTime * 1.1 + hash(cell)), ring = smoothstep(0.05, 0.0, abs(length(spot) - age * 0.45)) * (1.0 - age);
      vec3 c = mix(vec3(0.006, 0.028, 0.036), mirror, clamp(fresnel * 1.15, 0.0, 1.0)) + ring * 0.05 * uRain * smoothstep(40.0, 5.0, far);
      gl_FragColor = vec4(mix(c, uFog, smoothstep(60.0, 200.0, far)), mix(0.9, 1.0, fresnel));
    }`.replace('n0(p)', 'vec2(sin(p.y * 0.4), cos(p.x * 0.37))'),
};

// One sheet of water at a fixed height that follows the rider; the land decides where it shows.
export function createWater(scene, terrain) {
  const water = new Reflector(new THREE.PlaneGeometry(SPAN, SPAN), { textureWidth: 512, textureHeight: 512, clipBias: 0.01, multisample: 0, shader: WATER_SHADER });
  water.material.transparent = true;
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.layers.set(1);
  scene.add(water);
  const u = water.material.uniforms, frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
  // Reflector redraws the mirror image in the middle of drawing the scene, which stalls the graphics card.
  // Here it is drawn beforehand, and only every other frame: nobody can tell, and it costs far less.
  const mirror = water.onBeforeRender;
  let on = true, frame = 0;
  water.onBeforeRender = () => {};

  return {
    // call last, once the camera has moved and before the scene is drawn
    update(time, x, z, camera, fog, renderer) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      water.visible = terrain.waterInView(frustum, x, z); // no water in sight, no second drawing of the world
      water.position.x = x;
      water.position.z = z;
      u.uTime.value = time;
      u.uFog.value.copy(fog);
      u.uSky.value.copy(fog).multiplyScalar(1.5);
      if (!on || !water.visible || frame++ % 2) return;
      water.updateMatrixWorld();
      mirror.call(water, renderer, scene, camera);
    },
    setRain(on) { u.uRain.value = on ? 1 : 0; },
    setReflections(value) { on = value; u.uMirror.value = value ? 1 : 0; },
  };
}
