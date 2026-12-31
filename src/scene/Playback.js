import { isSolid } from '../ai/appearance.js';
import { solidGeometry, solidMaterial, releaseMesh } from './solids.js';
import * as THREE from 'three';
import { transferVolume, BEAKER_HEIGHT, BEAKER_RADIUS } from '../xr/pouring.js';

const ease = (t, start, end) => THREE.MathUtils.smootherstep(t, start, end);
export const PLAY_DURATION = 9;

// A ribbon of circular sections contracts as the stream accelerates.
// A moving front and tail account for the time of flight at each end.
export class PourStream extends THREE.Group {
  constructor() {
    super();
    this.visible = false;
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 10, 24, true);
    this.water = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
      transparent: true, opacity: 0.75, roughness: 0.13, depthWrite: false,
      side: THREE.DoubleSide, clearcoat: 0.8,
    }));
    this.water.renderOrder = 7;
    this.water.frustumCulled = false;
    this.add(this.water);
    this.dropPose = new THREE.Object3D();
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshStandardMaterial({transparent: true, depthWrite: false, opacity: 0.75, roughness: 0.16}), 14);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 7;
    this.add(this.drops);
    this.rings = [0, 1].map(() => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 32),
        new THREE.MeshBasicMaterial({color: '#eaffff', transparent: true, depthWrite: false, side: THREE.DoubleSide}));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 7;
      this.add(ring);
      return ring;
    });
  }

  drawSolid(origin, end, color, t, front, tail, spec, scale) {
    const {form} = spec;
    const coarse = form === 'metal' || form === 'chunks';
    if (this.grainForm !== form) {
      releaseMesh(this.grains);
      this.grainForm = form;
      this.grains = new THREE.InstancedMesh(solidGeometry(form), solidMaterial(form, color, spec.roughness), 90);
      this.grains.frustumCulled = false;
      this.add(this.grains);
      this.piece = new THREE.Object3D();
    }
    const p = this.piece;
    this.grains.visible = true;
    this.grains.material.color.copy(color);
    this.grains.material.emissive.copy(color);
    let count = 0;
    // Powder falls as a diffuse cascade. Larger pieces rotate separately.
    for (let i = 0; i < (coarse ? 1 : 90); i++) {
      const f = (t * (coarse ? 3 : 5.4) + i * 0.618) % 1;
      if (f < tail || f > front) continue;
      const scatter = coarse ? 0 : scale * (0.016 + 0.024 * f) * Math.sin(i*34.2);
      p.position.lerpVectors(origin, end, f);
      p.position.y = THREE.MathUtils.lerp(origin.y, end.y, f * (0.14 + 0.86 * f));
      p.position.x += scatter * Math.cos(i * 2.4);
      p.position.z += scatter * Math.sin(i * 2.4);
      p.rotation.set(4*f+i, i+f, 5*f);
      const size = coarse ? 0.048 : form === 'crystals' ? 0.018 : 0.009;
      p.scale.setScalar(scale * size * (0.88 + 0.18 * Math.sin(i)));
      p.updateMatrix();
      this.grains.setMatrixAt(count++, p.matrix);
    }
    this.grains.count = count;
    this.grains.instanceMatrix.needsUpdate = true;
  }

  draw(origin, end, color, t, width, front = 1, tail = 0, impact = true, spec = {}, scale = 1) {
    this.visible = true;
    this.drops.visible = false;
    const solid = isSolid(spec.form);
    this.water.visible = !solid && spec.form !== 'gas';
    if (this.grains) this.grains.visible = false;
    if (!this.water.visible) {
      this.rings.forEach(r => { r.visible = false; });
      if (solid) this.drawSolid(origin, end, color, t, front, tail, spec, scale);
      return;
    }
    const viscosity = {thin: 0, medium: 0.45, thick: 1}[spec.viscosity] ?? 0;
    const {geometry, material} = this.water;
    material.opacity = Math.min(0.94, 0.48 + (spec.opacity ?? 0.45) * 0.6);
    material.roughness = spec.roughness ?? 0.13;
    material.color.copy(color);
    material.emissive.copy(color).multiplyScalar(0.22);
    const breakup = Math.max(tail, 1 - ease(width / scale, 0.009, 0.017)) * (1 - viscosity * 0.7);
    const points = geometry.attributes.position;
    const length = origin.distanceTo(end);
    for (let i = 0; i <= 24; i++) {
      const s = THREE.MathUtils.lerp(tail, front, i / 24);
      const y = s * (0.16 + 0.84 * s);
      const neck = Math.sin(26 * s - t * 27) * (0.08 + 0.16 * s) * (1 - viscosity);
      const r = width * (1 - breakup) * (1 + neck) / Math.sqrt(1 + s * (3.1 - 2.4 * viscosity));
      const x = THREE.MathUtils.lerp(origin.x, end.x, s) + width * 0.12 * s * Math.sin(s * 15 - t * 22);
      const z = THREE.MathUtils.lerp(origin.z, end.z, s);
      for (let j = 0; j <= 10; j++) {
        const a = j * Math.PI / 5;
        points.setXYZ(i * 11 + j, x + Math.sin(a) * r, THREE.MathUtils.lerp(origin.y, end.y, y), z + Math.cos(a) * r);
      }
    }
    points.needsUpdate = true;
    geometry.computeVertexNormals();
    // Separate the trailing thread into droplets. Small secondary drops leave
    // the point of impact, crest and fall with a short ballistic trajectory.
    const p = this.dropPose;
    this.drops.material.color.copy(color);
    this.drops.material.emissive.copy(color).multiplyScalar(0.24);
    let n = 0;
    for (let i = 0; i < 14; i++) {
      const phase = (t * (4.3 + i * 0.08) + i * 0.618) % 1;
      if (i < 4) {
        if (breakup < 0.03 || phase > front || phase < tail) continue;
        p.position.lerpVectors(origin, end, phase);
        p.position.y = THREE.MathUtils.lerp(origin.y, end.y, phase * (0.16 + 0.84 * phase));
        p.scale.setScalar(width * (0.55 + 0.38 * i / 4) * Math.sqrt(breakup));
        p.scale.y *= 1.35;
      } else {
        if (!impact || front < 1 || viscosity > 0.8 || length < width * 3) continue;
        const distance = width * (1 + i * 0.23) * phase;
        p.position.copy(end);
        p.position.x += Math.cos(i * 2.4) * distance;
        p.position.z += Math.sin(i * 2.4) * distance;
        p.position.y += Math.min(length * 0.24, width * 3) * 4 * phase * (1 - phase) * (1 - viscosity);
        p.scale.setScalar(width * (0.12 + 0.13 * Math.sin(i)**2) * (1 - tail));
      }
      p.updateMatrix();
      this.drops.setMatrixAt(n++, p.matrix);
    }
    this.drops.count = n;
    this.drops.visible = n > 0;
    this.drops.instanceMatrix.needsUpdate = true;
    this.rings.forEach((ring, i) => {
      ring.visible = impact && front >= 1;
      const phase = (t * 3.1 + i * 0.5) % 1;
      ring.position.copy(end);
      ring.position.y += width * 0.15;
      ring.scale.setScalar(Math.min(width * 4, length * 0.22) * (0.25 + 0.75 * phase));
      ring.material.opacity = 0.75 * (1 - phase);
    });
  }

  dispose() {
    releaseMesh(this.grains);
    releaseMesh(this.drops);
    this.traverse(child => { child.geometry?.dispose(); child.material?.dispose(); });
  }
}

export class Playback {
  constructor(beakers, streams) {
    this.beakers = beakers;
    this.streams = streams;
    this.appearances = beakers.map(b => ({...b.userData.beaker.appearance}));
    this.elapsed = 0;
    this.transferred = [0, 0];
  }

  step(dt) {
    this.elapsed += dt;
    const receiver = this.beakers[2];
    const target = receiver.userData.beaker;
    for (let i = 0; i < 2; i++) {
      const source = this.beakers[i];
      const parts = source.userData.beaker;
      const t = this.elapsed - 3.58 * i;
      const side = i === 0 ? -1 : 1;
      const lift = ease(t, 0.12, 1.16) * (1 - ease(t, 2.72, 3.76));
      const reach = ease(t, 0.55, 1.24) * (1 - ease(t, 2.78, 3.38));
      const solid = isSolid(this.appearances[i].form);
      const viscosity = this.appearances[i].viscosity;
      const flowEnd = viscosity === 'thick' ? 2.82 : viscosity === 'medium' ? 2.73 : 2.65;
      const flow = THREE.MathUtils.smoothstep(t, 1.25, flowEnd);
      // In a cylinder, retained volume below the low lip falls with cot(tilt).
      const angle = (solid ? 1.54 + flow * 0.31 : 0.961 + flow * (0.324 + flow * 0.086)) * ease(t, 0.54, 1.25)
        * (1 - ease(t, 2.75, 3.47));
      source.rotation.z = side * angle;
      const rim = new THREE.Vector3(-side * BEAKER_RADIUS, BEAKER_HEIGHT, 0).applyQuaternion(source.quaternion);
      source.position.copy(parts.homePosition);
      source.position.x = THREE.MathUtils.lerp(source.position.x, side * 0.086 - rim.x, reach);
      source.position.y = lift * (0.82 - rim.y * reach);
      source.position.z = -0.02 * reach;
      const stream = this.streams[i];
      stream.visible = false;
      // Transfer when the front of the stream arrives at the receiver.
      const landed = THREE.MathUtils.smoothstep(t, 1.4, flowEnd + 0.15) * (solid ? 0.55 : 0.45);
      const amount = landed - this.transferred[i];
      if (amount > 0) transferVolume(parts, target, amount);
      this.transferred[i] = landed;
      if (t > 1.25 && t < flowEnd + 0.15) {
        const lip = rim.add(source.position);
        const end = receiver.position.clone();
        end.y += target.content.userData.level * receiver.scale.y;
        end.x += 0.036 * side;
        const width = 0.009 + 0.022 * Math.sqrt(Math.sin(Math.PI * flow));
        stream.draw(lip, end, parts.contentMaterial.color, t, width,
          Math.min(1, (t - 1.25) / 0.15), Math.max(0, (t - flowEnd) / 0.15), true, this.appearances[i]);
      }
    }
    if (this.elapsed < 1.25) return 'Lifting first beaker';
    if (this.elapsed < 3.58) return 'Pouring first ingredient';
    if (this.elapsed < 4.83) return 'Lifting second beaker';
    return this.elapsed < 6.38 ? 'Mixing reactants' : 'Observing reaction';
  }
}
