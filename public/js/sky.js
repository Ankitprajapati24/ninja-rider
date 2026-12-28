import * as THREE from 'three';

const WIDTH = 768, HEIGHT = 192, STRIPS = 12;
const FULL_SCREEN = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// the panorama gives half its rows to the 15 degrees above the horizon, where the colours are
const LAYOUT = 'float toHeight(float v) { return v * v * 1.5708; } float toV(float h) { return sqrt(max(h, 0.0) / 1.5708); }';

const PANORAMA = `varying vec2 vUv; uniform vec3 uSun; uniform float uTime, uGain, uCover;
  ${LAYOUT}
  const float EARTH = 6371e3, AIR = 6471e3, HR = 8e3, HM = 1.2e3;
  const vec3 RAYLEIGH = vec3(5.8e-6, 13.5e-6, 33.1e-6); const float MIE = 9e-6;
  // distances along a ray to a sphere around the planet's centre
  vec2 hit(vec3 o, vec3 d, float r) {
    float b = dot(o, d), c = dot(o, o) - r * r, q = b * b - c;
    return q < 0.0 ? vec2(1e9, -1e9) : vec2(-b - sqrt(q), -b + sqrt(q));
  }
  // Atmospheric scattering: follow the view ray through the air and add up the sunlight each
  // stretch bends toward the eye. Blue scatters most, so long evening paths turn red.
  vec3 atmosphere(vec3 dir) {
    vec3 eye = vec3(0.0, EARTH + 60.0, 0.0);
    float len = hit(eye, dir, AIR).y / 14.0, mu = dot(dir, uSun), g = 0.78;
    vec2 depth = vec2(0.0); vec3 red = vec3(0.0), haze = vec3(0.0);
    for (int i = 0; i < 14; i++) {
      vec3 p = eye + dir * len * (float(i) + 0.5);
      float h = length(p) - EARTH;
      vec2 air = exp(-h / vec2(HR, HM)) * len;
      depth += air;
      vec2 ground = hit(p, uSun, EARTH);
      if (ground.x > 0.0 && ground.y > 0.0 && ground.x < 1e8) continue; // this air is in the Earth's shadow
      float sunLen = hit(p, uSun, AIR).y / 5.0; vec2 sunDepth = vec2(0.0);
      for (int j = 0; j < 5; j++) sunDepth += exp(-(length(p + uSun * sunLen * (float(j) + 0.5)) - EARTH) / vec2(HR, HM)) * sunLen;
      vec3 lost = exp(-(RAYLEIGH * (depth.x + sunDepth.x) + MIE * 1.1 * (depth.y + sunDepth.y)));
      red += air.x * lost; haze += air.y * lost;
    }
    float ray = 0.0597 * (1.0 + mu * mu);
    float mie = 0.1194 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
    return min(3.4 * (red * RAYLEIGH * ray + haze * MIE * mie), vec3(2.5));
  }
  float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float cloud(vec3 p) {
    float layer = smoothstep(1.4, 1.75, p.y) * smoothstep(2.7, 2.0, p.y);
    p += vec3(uTime * 0.012, 0.0, uTime * 0.007);
    float d = noise(p * 0.75) * 0.55 + noise(p * 1.9) * 0.27 + noise(p * 4.3) * 0.13 + noise(p * 9.0) * 0.06;
    return max(0.0, d - uCover) * layer * 6.5;
  }
  void main() {
    float az = (vUv.x - 0.5) * 6.28318, el = toHeight(vUv.y);
    vec3 dir = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
    vec3 sky = min(atmosphere(dir) * uGain, vec3(2.0));
    // Volumetric clouds: step through a layer of 3D noise; at each step look toward the light to see how shaded it is
    vec3 light = vec3(0.0); float through = 1.0;
    vec3 lit = atmosphere(normalize(vec3(uSun.x, 0.07, uSun.z))) * 1.1 * uGain + vec3(0.022, 0.03, 0.05);
    float high = smoothstep(0.1, 0.5, uSun.y); // white clouds under a high sun
    lit = mix(lit, vec3(1.15, 1.13, 1.1), high);
    if (dir.y > 0.035) {
      float from = 1.4 / dir.y, to = min(2.7 / dir.y, from + 7.0), size = (to - from) / 16.0;
      float t = from + size * hash(vec3(gl_FragCoord.xy, 1.0));
      vec3 toLight = normalize(uSun + vec3(0.0, 0.35, 0.0));
      for (int i = 0; i < 16 && through > 0.03; i++, t += size) {
        vec3 p = dir * t; float d = cloud(p);
        if (d <= 0.0) continue;
        float shade = exp(-(cloud(p + toLight * 0.18) + cloud(p + toLight * 0.45)) * 0.9);
        float gone = exp(-d * size * 2.4);
        light += through * (1.0 - gone) * mix(sky * 0.5, lit, 0.2 + 0.8 * shade);
        through *= gone;
      }
      float distant = smoothstep(0.035, 0.12, dir.y); // far clouds melt into the haze
      light *= distant; through = mix(1.0, through, distant);
    }
    gl_FragColor = vec4(sky * through + light, through);
  }`;

// The sky. The costly part is painted into a panorama a strip at a time, a twelfth each frame;
// the dome itself only looks it up and adds the moonlit night photo behind the clouds.
export function createSky(scene, renderer) {
  const target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  const sun = new THREE.Vector3();
  const painter = new THREE.ShaderMaterial({ vertexShader: FULL_SCREEN, fragmentShader: PANORAMA, depthTest: false, depthWrite: false,
    uniforms: { uSun: { value: sun }, uTime: { value: 0 }, uGain: { value: 1 }, uCover: { value: 0.55 } } });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), painter), flat = new THREE.Camera(), stage = new THREE.Scene();
  quad.frustumCulled = false;
  stage.add(quad);

  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: target.texture }, tNight: { value: null }, uNight: { value: 0 }, uFog: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir; uniform sampler2D tSky, tNight; uniform float uNight; uniform vec3 uFog;
      ${LAYOUT}
      void main() {
        vec3 d = normalize(vDir); float u = atan(d.z, d.x) / 6.28318 + 0.5;
        vec4 sky = texture2D(tSky, vec2(u, clamp(toV(asin(clamp(d.y, -1.0, 1.0))), 0.01, 0.99)));
        vec3 night = min(texture2D(tNight, vec2(u, asin(clamp(d.y, -1.0, 1.0)) / 3.14159 + 0.5)).rgb, vec3(60.0));
        vec3 c = sky.rgb + night * uNight * sky.a;
        gl_FragColor = vec4(mix(uFog, c, smoothstep(-0.03, 0.05, d.y)), 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), domeMat);
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  scene.add(dome);

  const fog = scene.fog.color;
  let strip = 0;
  function paint(from, count) {
    const width = WIDTH / STRIPS, before = renderer.getRenderTarget();
    target.scissorTest = true;
    target.scissor.set(from * width, 0, width * count, HEIGHT);
    renderer.setRenderTarget(target);
    renderer.render(stage, flat);
    renderer.setRenderTarget(before);
  }

  const pmrem = new THREE.PMREMGenerator(renderer), surroundings = new THREE.Scene();
  let light = null;

  return {
    setNight(texture) { domeMat.uniforms.tNight.value = texture; },
    // time: one of TIMES. Repaints the whole sky, and lights shiny things with it.
    setTime(time, clock) {
      const height = THREE.MathUtils.degToRad(time.sun);
      sun.set(time.heading[0] * Math.cos(height), Math.sin(height), time.heading[1] * Math.cos(height)).normalize();
      Object.assign(painter.uniforms.uGain, { value: time.gain });
      Object.assign(painter.uniforms.uCover, { value: time.cover });
      painter.uniforms.uTime.value = clock;
      domeMat.uniforms.uNight.value = domeMat.uniforms.tNight.value ? time.stars : 0;
      fog.set(time.fog);
      domeMat.uniforms.uFog.value.copy(fog);
      paint(0, STRIPS);
      surroundings.add(dome);
      dome.position.set(0, 0, 0);
      const next = pmrem.fromScene(surroundings, 0.02, 1, 2000);
      scene.add(dome);
      light?.dispose();
      light = next;
      scene.environment = next.texture;
    },
    update(clock, camera) {
      painter.uniforms.uTime.value = clock;
      dome.position.copy(camera.position);
      paint(strip, 1);
      strip = (strip + 1) % STRIPS;
    },
  };
}
