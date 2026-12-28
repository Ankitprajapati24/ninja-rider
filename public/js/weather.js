import * as THREE from 'three';

const RAIN = 900, RAIN_BOX = 18;

// Rain over the whole world.
export function createWeather(scene) {
  // --- rain, wrapped around the camera entirely on the GPU
  const drops = new Float32Array(RAIN * 6), ends = new Float32Array(RAIN * 2);
  for (let i = 0; i < RAIN; i++) {
    const p = [Math.random(), Math.random(), Math.random()];
    drops.set([...p, ...p], i * 6);
    ends[i * 2 + 1] = 1;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(drops, 3));
  rainGeo.setAttribute('end', new THREE.BufferAttribute(ends, 1));
  const rainMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() } },
    vertexShader: `attribute float end; uniform float uTime; uniform vec3 uCenter; varying float vA;
      void main() {
        vec3 box = vec3(${(RAIN_BOX * 2).toFixed(1)}, 14.0, ${(RAIN_BOX * 2).toFixed(1)});
        vec3 p = position * box;
        p.y -= uTime * (15.0 + 5.0 * position.x);
        p.x += uTime * 1.2;
        vec3 low = uCenter - box * 0.5;
        p = low + mod(p - low, box);
        p += vec3(-0.035, 0.55, 0.0) * end;
        vA = (1.0 - end) * 0.34 + 0.04;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(0.6, 0.72, 0.95) * vA, 1.0); }',
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.layers.set(1);
  scene.add(rain);

  return {
    setRain(on) { rain.visible = on; },
    update(t, camera) {
      rainMat.uniforms.uTime.value = t;
      rainMat.uniforms.uCenter.value.copy(camera.position);
    },
  };
}
