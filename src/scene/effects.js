import { motionFor } from '../ai/appearance.js';
import * as THREE from 'three';

function seeded(index, offset = 0) {
  const v = Math.sin(index * 91.37 + offset * 17.13) * 4817.631;
  return v - Math.floor(v);
}

function createPoints(count, color, size) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (seeded(i, 1) - 0.5) * 0.31;
    positions[i * 3 + 1] = 0.08 + seeded(i, 2) * 0.4;
    positions[i * 3 + 2] = (seeded(i, 3) - 0.5) * 0.25;
    speeds[i] = 0.11 + seeded(i, 4) * 0.19;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const pixels = new Uint8Array(32 * 32 * 4);
  for (let i = 0; i < 1024; i++) {
    const d = Math.hypot(i % 32 - 15.5, Math.floor(i / 32) - 15.5) / 16;
    pixels.set([255, 255, 255, 255 * Math.max(0, 1 - d * d) ** 2], 4 * i);
  }
  const map = new THREE.DataTexture(pixels, 32, 32);
  map.needsUpdate = true;
  const material = new THREE.PointsMaterial({
    map,
    color,
    size,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.userData.speeds = speeds;
  points.renderOrder = 9;
  points.frustumCulled = false;
  return points;
}

// A single instanced draw per population keeps the stereo workload small.
// Rim highlights give the rising gas a translucent shell. The precipitate
// instead has a soft, cloudy core and gradually collects at the bottom.
function population(count, color, bubbles) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { tint: {value: new THREE.Color(color)} },
    vertexShader: `
      varying vec3 n;
      varying vec3 v;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        n = normalMatrix * mat3(instanceMatrix) * normal;
        v = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 n;
      varying vec3 v;
      uniform vec3 tint;
      void main() {
        vec3 N = normalize(n);
        float facing = abs(dot(N, normalize(v)));
        float glint = pow(max(0., dot(N, normalize(vec3(-.4,.5,.75)))), 18.);
        ${bubbles ? `
        float edge = pow(1. - facing, 1.18);
        gl_FragColor = vec4(mix(tint * (.37 + .46 * edge), vec3(1.), clamp(glint + .43 * edge,0.,1.)), .085 + .94 * edge + glint);
        ` : `
        gl_FragColor = vec4(tint * (.82 + .32 * N.y), .72 * facing * facing);
        `}
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5), material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

// Activity has a rapid onset, intermittent jets and a decaying tail.
export function activityAt(motion, elapsed) {
  const age = elapsed - motion.onset;
  const fraction = age / motion.duration;
  if (age <= 0 || fraction >= 1) return 0;
  const start = THREE.MathUtils.smoothstep(fraction, 0, 0.12 - 0.092 * motion.intensity);
  const decay = 1 - THREE.MathUtils.smoothstep(fraction, 0.24, 1);
  const pulses = 0.88 + 0.08 * Math.sin(10 * age) + 0.04 * Math.sin(21 * age);
  return motion.intensity * start * decay * pulses;
}

function updatePopulation(effect) {
  const { particles, transform: p, type, motion } = effect;
  const t = Math.max(0, effect.elapsed - motion.onset);
  const level = effect.productLiquid.userData.level ?? 0.44;
  const depth = Math.max(0.001, level - 0.042);
  const sediment = type === 'precipitate';
  const activity = activityAt(motion, effect.elapsed);
  // Integrate speed so decaying activity never reverses bubble travel.
  effect.rise = (effect.rise ?? 0) + activity * (t - (effect.lastTime ?? 0));
  effect.lastTime = t;
  const settled = sediment && t > motion.settling + 2;
  if (settled && effect.lastLevel === level) return;
  if (settled) effect.lastLevel = level;
  const limit = particles.instanceMatrix.count;
  particles.visible = sediment || activity > 0.001;
  if (!particles.visible) return;
  const count = sediment ? limit : Math.ceil(limit * Math.sqrt(activity));
  particles.count = count;
  for (let i = 0; i < count; i++) {
    const a = seeded(i, 12), b = seeded(i, 4), c = seeded(i, 27);
    const age = Math.max(0, t - a * (0.85 - 0.64 * motion.intensity));
    let theta = i * 2.39996;
    let radius = 0.164 * Math.sqrt(c);
    if (sediment) {
      const settle = THREE.MathUtils.smoothstep(age, 0.32, motion.settling * (0.5 + 0.5 * b));
      theta += 3 * (1 - Math.exp(-age * 1.5));
      radius *= 1 - Math.exp(-age * 2.8);
      const y = 0.046 + depth * (0.15 + a * 0.76) * (1 - settle) + 0.013 * b;
      const size = Math.min(Math.max(0.009, depth * 0.34),
        (0.016 + (0.017 + 0.028 * motion.grainSize) * b) * Math.min(1, age * 7));
      p.scale.set(size, size * (1.2 - 0.82 * settle), size);
      p.position.set(Math.cos(theta) * radius, y, Math.sin(theta) * radius);
    } else {
      const phase = (age * (0.44 + c * 0.59) + effect.rise * 1.25 + a) % 1;
      const size = (0.0034 + 0.022 * b * b * (0.36 + 1.58 * motion.bubbleSize))
        * Math.min(1, age * 10, activity * 18) * (0.55 + phase * 0.85);
      const wobble = Math.sin(phase * 9 + i) * (0.004 + 0.013 * activity);
      const froth = type === 'foam' || seeded(i, 33) < motion.froth * 0.85;
      const local = motion.source === 'solid' && effect.anchor;
      const pop = THREE.MathUtils.smoothstep(phase, 0, 0.06) * (1 - THREE.MathUtils.smoothstep(phase, 0.93, 1));
      if (local) radius *= 0.28;
      const x = (local ? effect.anchor.x : 0) + radius * Math.cos(theta) + wobble;
      const z = (local ? effect.anchor.z : 0) + radius * Math.sin(theta);
      const base = local ? THREE.MathUtils.clamp(effect.anchor.y - 0.045, 0.042, level) :
        motion.source === 'surface' ? level - depth * 0.15 : 0.043;
      if (froth) {
        const thickness = (type === 'foam' ? 0.24 : 0.105) * motion.froth * activity;
        p.position.set(x, level + thickness * c + 0.008 * Math.sin(t * 8 + i), z);
        p.scale.setScalar((size + 0.012 * activity) * pop);
        p.scale.y *= 0.79;
      } else if (activity > 0.57 && i % 9 === 0) {
        const arc = 4 * phase * (1 - phase);
        p.position.set(x, level + arc * (activity - 0.57) * (0.12 + 0.4*b), z);
        p.scale.setScalar(size * 0.55);
      } else {
        p.position.set(x, THREE.MathUtils.lerp(base, level, phase * (0.6 + 0.4 * phase)), z);
        p.scale.setScalar(size * pop);
        p.scale.y *= 1 + 0.15 * Math.sin(phase * 14);
      }
    }
    p.updateMatrix();
    particles.setMatrixAt(i, p.matrix);
  }
  particles.instanceMatrix.needsUpdate = true;
}

export function createReactionEffect(
  type,
  productLiquid,
  reaction,
) {
  const { startColor, productColor, effectColor } = reaction;
  const group = new THREE.Group();
  const state = { type, group, productLiquid, motion: motionFor(reaction), elapsed: 0 };
  const visibleEffectColor = effectColor || productColor;

  if (type === 'explosion' || type === 'flame') {
    state.points = createPoints(180, visibleEffectColor, 0.072);
    state.points.material.blending = THREE.AdditiveBlending;
    group.add(state.points);
    if (type === 'explosion') {
      state.ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.008, 6, 48),
        new THREE.MeshBasicMaterial({ color: visibleEffectColor, transparent: true, opacity: 0.65, depthWrite: false }));
      state.ring.rotation.x = Math.PI / 2;
      state.ring.position.y = 0.58;
      group.add(state.ring);
    }
  }

  if (['precipitate', 'bubbles', 'foam'].includes(type)) {
    state.transform = new THREE.Object3D();
    state.particles = population(type === 'bubbles' ? 228 : 172, visibleEffectColor, type !== 'precipitate');
    group.add(state.particles);
  }

  if (type === 'color_change' || type === 'precipitate') {
    state.startColor = new THREE.Color(startColor || productColor);
    state.endColor = new THREE.Color(productColor);
  }

  return state;
}

export function updateReactionEffect(effect, deltaSeconds) {
  if (!effect) return;
  effect.elapsed += deltaSeconds;
  effect.group.visible = effect.elapsed >= effect.motion.onset;
  if (!effect.group.visible) return;
  const activeTime = effect.elapsed - effect.motion.onset;

  if (effect.type === 'explosion' || effect.type === 'flame') {
    const positions = effect.points.geometry.attributes.position.array;
    const t = activeTime;
    for (let i = 0; i < positions.length / 3; i++) {
      const angle = seeded(i, 6) * Math.PI * 2;
      if (effect.type === 'explosion') {
        const travel = Math.min(t, 2.8);
        const radius = (0.10 + seeded(i, 7) * 0.5) * travel;
        positions[i * 3] = Math.cos(angle) * radius;
        positions[i * 3 + 1] = Math.max(0.06, (effect.productLiquid.userData.level ?? 0.45) + (0.3 + seeded(i, 8) * 0.7) * travel - 0.35 * travel * travel);
        positions[i * 3 + 2] = Math.sin(angle) * radius;
      } else {
        const life = (t * (0.5 + seeded(i, 7)) + seeded(i, 8)) % 1;
        positions[i * 3] = Math.cos(angle) * 0.16 * (1 - life);
        positions[i * 3 + 1] = (effect.productLiquid.userData.level ?? 0.45) + life * 0.65;
        positions[i * 3 + 2] = Math.sin(angle) * 0.16 * (1 - life);
      }
    }
    effect.points.geometry.attributes.position.needsUpdate = true;
    if (effect.ring) {
      effect.ring.scale.setScalar(1 + Math.min(t, 2.8) * 4);
      effect.ring.material.opacity = Math.max(0, 0.65 * (1 - t / 1.4));
      effect.points.material.opacity = Math.max(0, 1 - t / 2.8);
    }
  }

  if (effect.particles) updatePopulation(effect);

  if (effect.endColor) {
    if (effect.type === 'precipitate') {
      // Suspended solids cloud the liquid, then clear as sediment settles.
      effect.productLiquid.material.opacity = 0.27 + 0.67 * effect.motion.intensity * Math.min(1, activeTime * 5)
        * (1 - THREE.MathUtils.smoothstep(activeTime, 0.4, effect.motion.settling));
    }
    effect.productLiquid.material.color.lerpColors(
      effect.startColor,
      effect.endColor,
      THREE.MathUtils.smoothstep(activeTime, 0, effect.type === 'precipitate' ? effect.motion.settling : effect.motion.duration * 0.6),
    );
    effect.productLiquid.material.emissive
      ?.copy(effect.productLiquid.material.color)
      .multiplyScalar(0.08);
  }
}

export function disposeReactionEffect(effect) {
  if (!effect) return;
  effect.group.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
    object.material?.map?.dispose();
    object.geometry?.dispose();
    if (Array.isArray(object.material)) {
      object.material.forEach((material) => material.dispose());
    } else {
      object.material?.dispose();
    }
  });
  effect.group.removeFromParent();
}
