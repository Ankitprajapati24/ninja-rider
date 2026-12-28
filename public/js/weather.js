import * as THREE from 'three';

const BEAM_LENGTH = 11, RAIN = 900, RAIN_BOX = 18;

const BEAM_SHADER = {
  uniforms: { uTime: { value: 0 } },
  vertexShader: `varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vView;
    void main() {
      vLocal = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vNormalV = normalize(normalMatrix * normal); vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform float uTime; varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vView;
    void main() {
      float along = clamp(vLocal.z / ${BEAM_LENGTH.toFixed(1)}, 0.0, 1.0);
      float soft = pow(abs(dot(normalize(vNormalV), normalize(vView))), 1.8);
      float fog = 0.8 + 0.2 * sin(vLocal.z * 2.1 - uTime * 1.4) * sin(vLocal.x * 3.0 + uTime);
      gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * pow(1.0 - along, 2.2) * soft * fog * 0.30, 1.0);
    }`,
};

// Rain over the whole world, and the lantern beams it shows up in.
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

  let beamMat = null;
  const beams = [];
  // Two lantern beams in front of a horse; the cones are cheap stand-ins for real volumetric light.
  function addBeams(horse) {
    beamMat = new THREE.ShaderMaterial({ ...BEAM_SHADER, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const cone = new THREE.CylinderGeometry(0.05, 1.5, BEAM_LENGTH, 40, 12, true);
    cone.rotateX(-Math.PI / 2);
    cone.translate(0, 0, BEAM_LENGTH / 2);
    for (const lamp of horse.lamps) {
      const beam = new THREE.Mesh(cone, beamMat);
      beam.rotation.set(0.1, Math.sign(lamp.position.x) * 0.1, 0);
      beam.layers.set(1);
      lamp.add(beam);
      beams.push(beam);
    }
    const spot = new THREE.SpotLight(0xffd9a0, 50, 26, 0.5, 0.7, 1.6);
    spot.position.set(0, 1.4, 0.8);
    spot.target.position.set(0, 0.2, 9);
    horse.core.add(spot, spot.target);
  }

  return {
    addBeams,
    update(t, camera) {
      rainMat.uniforms.uTime.value = t;
      rainMat.uniforms.uCenter.value.copy(camera.position);
      if (beamMat) beamMat.uniforms.uTime.value = t;
    },
    setBeams(on) { for (const b of beams) b.visible = on; },
  };
}
