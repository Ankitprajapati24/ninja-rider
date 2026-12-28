import * as THREE from 'three';
import { createNinja } from './ninja.js';
import { FIGHTERS } from './fighters.js';

const SIZE = 192;

// Draws a head-and-shoulders picture of each fighter for the menu, one per idle moment.
export function takePortraits(renderer, environment, onReady) {
  const scene = new THREE.Scene();
  scene.environment = environment;
  const key = new THREE.DirectionalLight(0xffe0bd, 3);
  key.position.set(1.5, 2, 3);
  const rim = new THREE.DirectionalLight(0x5aa0ff, 5);
  rim.position.set(-2, 1.5, -2);
  scene.add(key, rim, new THREE.AmbientLight(0x8090b0, 1.2));
  const camera = new THREE.PerspectiveCamera(17, 1, 0.1, 10);
  camera.layers.enable(1);
  camera.position.set(0.55, 0.88, 2.1);
  camera.lookAt(0, 0.77, 0);
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const ctx = canvas.getContext('2d');

  const pose = { rear: 0, pitch: 0, turn: 0 }, still = { move: 0, gallop: 0, trot: 0, phase: 0 };
  function draw(i) {
    const fighter = FIGHTERS[i];
    const model = createNinja(fighter, { onStrike() {}, onRelease() {} });
    model.update(0.016, 1, pose, still);
    scene.add(model.root);
    renderer.setRenderTarget(target);
    const { r, g, b } = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setClearColor(new THREE.Color(r, g, b), alpha);
    renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels);
    renderer.setRenderTarget(null);
    scene.remove(model.root);
    model.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    const image = ctx.createImageData(SIZE, SIZE);
    // WebGL rows run bottom to top
    for (let y = 0; y < SIZE; y++) image.data.set(pixels.subarray((SIZE - 1 - y) * SIZE * 4, (SIZE - y) * SIZE * 4), y * SIZE * 4);
    // the picture was drawn in linear light: brighten it for the screen
    for (let p = 0; p < image.data.length; p++) if (p % 4 !== 3) image.data[p] = 255 * (image.data[p] / 255) ** (1 / 2.2);
    ctx.putImageData(image, 0, 0);
    onReady(fighter.id, canvas.toDataURL());
    if (i + 1 < FIGHTERS.length) setTimeout(draw, 30, i + 1);
    else target.dispose();
  }
  draw(0);
}
