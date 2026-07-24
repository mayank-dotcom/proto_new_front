---
name: threejs
description: |
  Create 3D graphics and animations with Three.js. Use when user wants 3D elements, WebGL, or interactive 3D experiences.
triggers:
  - "threejs"
  - "3d"
  - "webgl"
  - "3d animation"
  - "3d scene"
od:
  mode: prototype
  category: 3d-shaders
---

# threejs

Create 3D graphics and animations with Three.js.

## Installation

```bash
npm install three
```

## Basic Setup

```javascript
import * as THREE from 'three';

// Scene
const scene = new THREE.Scene();

// Camera
const camera = new THREE.PerspectiveCamera(
  75, // FOV
  window.innerWidth / window.innerHeight, // Aspect
  0.1, // Near
  1000 // Far
);
camera.position.z = 5;

// Renderer
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

// Add objects
const geometry = new THREE.BoxGeometry(1, 1, 1);
const material = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
const cube = new THREE.Mesh(geometry, material);
scene.add(cube);

// Animation loop
function animate() {
  requestAnimationFrame(animate);
  cube.rotation.x += 0.01;
  cube.rotation.y += 0.01;
  renderer.render(scene, camera);
}
animate();
```

## Common Geometries

```javascript
// Box
new THREE.BoxGeometry(1, 1, 1);

// Sphere
new THREE.SphereGeometry(1, 32, 32);

// Plane
new THREE.PlaneGeometry(1, 1);

// Torus
new THREE.TorusGeometry(1, 0.3, 16, 100);
```

## Lighting

```javascript
// Ambient light
const ambient = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambient);

// Directional light
const directional = new THREE.DirectionalLight(0xffffff, 1);
directional.position.set(5, 5, 5);
scene.add(directional);
```

## Materials

```javascript
// Basic - not affected by light
new THREE.MeshBasicMaterial({ color: 0x00ff00 });

// Standard - responds to light
new THREE.MeshStandardMaterial({
  color: 0x00ff00,
  roughness: 0.5,
  metalness: 0.5
});
```

## OrbitControls (Interactive)

```bash
npm install three/examples/jsm/controls/OrbitControls
```

```javascript
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
```
