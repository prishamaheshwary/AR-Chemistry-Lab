import * as THREE from 'three';
import { followGrip, BEAKER_RADIUS, BEAKER_HEIGHT } from './pouring.js';

// Read native WebXR poses: hand tracking stays optional and controller-only
// sessions do not depend on XR Blocks' required hand-tracking feature.
export class QuestInteraction {
  constructor(scene, panel, getBeakers, onSelect, placementTarget) {
    this.scene = scene;
    this.panel = panel;
    this.getBeakers = getBeakers;
    this.onSelect = onSelect;
    this.placementTarget = placementTarget;
    this.sources = new Map();
    this.held = new Map();
    this.raycaster = new THREE.Raycaster();
    this.enabled = true;
    this.nativePinches = new Set();
    this.squeezes = new Set();
    this.onSqueezeStart = ({inputSource}) => this.squeezes.add(inputSource);
    this.onSqueezeEnd = ({inputSource}) => this.squeezes.delete(inputSource);
    this.onPinchStart = ({ inputSource }) => { this.nativePinches.add(inputSource); };
    this.onPinchEnd = ({ inputSource }) => { this.nativePinches.delete(inputSource); };
  }

  bindSession(session) {
    if (this.session === session) return;
    this.session?.removeEventListener?.('selectstart', this.onPinchStart);
    this.session?.removeEventListener?.('selectend', this.onPinchEnd);
    this.session?.removeEventListener?.('squeezestart', this.onSqueezeStart);
    this.session?.removeEventListener?.('squeezeend', this.onSqueezeEnd);
    this.nativePinches.clear();
    this.squeezes.clear();
    this.session = session;
    session?.addEventListener?.('squeezestart', this.onSqueezeStart);
    session?.addEventListener?.('squeezeend', this.onSqueezeEnd);
    session?.addEventListener?.('selectstart', this.onPinchStart);
    session?.addEventListener?.('selectend', this.onPinchEnd);
  }

  createSource(source) {
    const root = new THREE.Group();
    const grip = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: '#92dfc2', emissive: '#173f32', roughness: 0.6 });
    const controller = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.10, 12), material);
    controller.rotation.x = -Math.PI / 4;
    controller.visible = !source.hand;
    grip.add(controller);
    const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: '#6ff0c1', transparent: true, opacity: 0.6 }));
    const cursor = new THREE.Mesh(new THREE.SphereGeometry(0.006, 12, 8), new THREE.MeshBasicMaterial({color: 0xffffff, depthTest: false}));
    cursor.renderOrder = 20;
    const ray = new THREE.Group(); ray.add(beam, cursor); beam.scale.z = 1.5;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.003, 6, 32), new THREE.MeshBasicMaterial({ color: '#a0ff90', depthTest: false }));
    halo.rotation.x = Math.PI / 2; halo.visible = false; halo.renderOrder = 15;
    root.add(grip, ray, halo);
    const joints = new Map();
    if (source.hand) {
      const geometry = new THREE.SphereGeometry(0.006, 6, 4);
      for (const [name] of source.hand) {
        const dot = new THREE.Mesh(geometry, material); root.add(dot); joints.set(name, dot);
      }
    }
    this.scene.add(root);
    const state = { source, root, grip, ray, halo, cursor, beam, wrist: null, openTime: 0, pressConsumed: false, missingTime: 0, joints, grabbing: false, selecting: false, offset: null, object: null, lastPosition: null };
    this.sources.set(source, state);
    return state;
  }

  nearest(state) {
    if (!this.enabled) return null;
    const world = state.grip.position;
    let nearest = null; let best = Infinity;
    for (const object of this.getBeakers()) {
      if (this.held.has(object)) continue;
      object.updateWorldMatrix(true, false);
      const local = object.worldToLocal(world.clone());
      const radius = Math.hypot(local.x, local.z);
      const worldScale = object.getWorldScale(new THREE.Vector3()).x;
      const distance = Math.hypot(Math.max(0, radius - BEAKER_RADIUS), Math.max(0, -local.y, local.y - BEAKER_HEIGHT)) * worldScale;
      // Avoid reaching across the gap and picking up an adjacent vessel.
      const score = distance + 0.1 * worldScale * local.distanceTo(new THREE.Vector3(0, BEAKER_HEIGHT / 2, 0));
      if (distance < (state.source.hand ? 0.072 : 0.085) && score < best) {
        nearest = object;
        best = score;
      }
    }
    return nearest;
  }

  pointed(ray, limit) {
    if (!this.enabled) return null;
    let result = null;
    for (const object of this.getBeakers()) {
      if (this.held.has(object)) continue;
      const a = object.localToWorld(new THREE.Vector3(0, 0.1, 0));
      const b = object.localToWorld(new THREE.Vector3(0, BEAKER_HEIGHT - 0.1, 0));
      const hit = new THREE.Vector3();
      const miss = Math.sqrt(ray.distanceSqToSegment(a, b, hit));
      const distance = ray.origin.distanceTo(hit);
      const radius = BEAKER_RADIUS * object.getWorldScale(new THREE.Vector3()).x;
      if (distance < 0.01 || distance >= limit || miss > radius + 0.028) continue;
      const score = miss + distance * 0.04;
      if (!result || score < result.score) result = {object, distance, score};
    }
    return result;
  }

  grab(state, nearest, remote) {
    if (!nearest) return false;
    state.grip.updateMatrixWorld(true);
    state.offset = state.grip.matrixWorld.clone().invert().multiply(nearest.matrixWorld);
    state.remote = null;
    if (remote) {
      // Rotate around the glass center instead of swinging it around a distant wrist.
      const center = nearest.localToWorld(new THREE.Vector3(0, BEAKER_HEIGHT / 2, 0));
      state.remote = {
        start: state.grip.position.clone(), center,
        pivot: center.clone().sub(state.grip.position).applyQuaternion(state.grip.quaternion.clone().invert()),
        matrix: new THREE.Matrix4(),
      };
    }
    state.object = nearest; this.held.set(nearest, state);
    nearest.userData.beaker.velocity.set(0, 0, 0);
    this.pulse(state, 0.35);
    return true;
  }

  release(state) {
    if (!state.object) return;
    const parts = state.object.userData.beaker;
    // Opening the fingers should put the glass down, not fling it.
    parts.velocity.set(0, 0, 0);
    if (state.object.userData.nameSprite) state.object.userData.nameSprite.visible = true;
    if (state.object.userData.formulaSprite) state.object.userData.formulaSprite.visible = true;
    parts.falling = true;
    this.held.delete(state.object);
    state.object = null; state.offset = null;
    this.pulse(state, 0.15);
  }

  pulse(state, strength) {
    const actuator = state.source.gamepad?.hapticActuators?.[0];
    try { actuator?.pulse(strength, 35)?.catch(() => {}); } catch { /* Optional hardware feedback. */ }
  }

  releaseAll() {
    for (const state of this.sources.values()) {
      this.release(state);
      if (state.grabbing) state.pressConsumed = true;
    }
  }

  update(frame, referenceSpace, dt) {
    if (!frame || !referenceSpace) return;
    this.bindSession(frame.session);
    const active = new Set(frame.session.inputSources);
    for (const [source, state] of this.sources) {
      if (!active.has(source)) { this.release(state); this.nativePinches.delete(source); this.squeezes.delete(source); this.disposeSource(state); this.sources.delete(source); }
    }
    let hovered = null;
    this.tracked = 0;
    this.targeted = false;
    for (const source of active) {
      if (source.targetRayMode !== 'tracked-pointer' && !source.hand && !source.gripSpace) continue;
      const state = this.sources.get(source) || this.createSource(source);
      const rayPose = frame.getPose(source.targetRaySpace, referenceSpace);
      let matrix = null; let grabbing = false;
      if (source.hand) {
        let thumb; let index; let wrist;
        for (const [name, joint] of source.hand) {
          const pose = frame.getJointPose(joint, referenceSpace);
          const dot = state.joints.get(name); dot.visible = Boolean(pose);
          if (pose) dot.position.copy(pose.transform.position);
          if (name === 'thumb-tip') thumb = pose;
          if (name === 'index-finger-tip') index = pose;
          if (name === 'wrist') wrist = pose;
        }
        if (thumb && index) {
          state.rayOnly = false;
          const a = new THREE.Vector3().copy(thumb.transform.position);
          const b = new THREE.Vector3().copy(index.transform.position);
          const radius = (thumb.radius || 0.008) + (index.radius || 0.008);
          const gap = a.distanceTo(b);
          // Some runtimes lose selectend if tracking is interrupted.
          if (gap >= 0.08) this.nativePinches.delete(source);
          const native = this.nativePinches.has(source);
          // Ignore a brief wobble near the release boundary. A deliberate opening releases immediately.
          state.openTime = gap > 0.05 && !native ? state.openTime + dt : 0;
          grabbing = native || (state.grabbing
            ? gap < 0.062 && state.openTime < 0.055
            : gap < Math.max(0.032, radius + 0.012));

          // Only use relative wrist rotation. Switching between index and wrist
          // coordinate systems mid-grab can otherwise flip the glass.
          const rotation = state.grip.quaternion.clone();
          const current = wrist && new THREE.Quaternion().setFromRotationMatrix(
            new THREE.Matrix4().fromArray(wrist.transform.matrix));
          if (current && state.wrist && state.object) {
            const delta = current.clone().multiply(state.wrist.invert());
            if (delta.angleTo(new THREE.Quaternion()) < 0.85) state.rawRotation.premultiply(delta);
            rotation.slerp(state.rawRotation, 1 - Math.exp(-dt * 34));
          } else state.rawRotation = rotation.clone();
          state.wrist = current;
          const position = a.add(b).multiplyScalar(0.5);
          if (state.object && state.lastPosition) {
            const speed = position.distanceTo(state.grip.position);
            position.lerp(state.grip.position, Math.exp(-dt * (30 + Math.min(65, speed * 1400))));
          }
          matrix = new THREE.Matrix4().makeRotationFromQuaternion(rotation).setPosition(position);
        }
      } else {
        const pose = source.gripSpace && frame.getPose(source.gripSpace, referenceSpace);
        if (pose || (!source.gripSpace && rayPose)) matrix = new THREE.Matrix4().fromArray((pose || rayPose).transform.matrix);
        grabbing = this.squeezes.has(source) || this.nativePinches.has(source)
          || Boolean(source.gamepad?.buttons[1]?.pressed || source.gamepad?.buttons[0]?.pressed);
      }
      if (!matrix && source.hand && rayPose && (!state.object || state.rayOnly)) {
        matrix = new THREE.Matrix4().fromArray(rayPose.transform.matrix);
        grabbing = this.nativePinches.has(source);
        state.rayOnly = true;
        state.wrist = null;
      }
      state.missingTime = matrix ? 0 : state.missingTime + dt;
      // Freeze a held vessel through short occlusions; never extrapolate a throw.
      if (!matrix && source.hand && state.object && state.missingTime < 0.20 && frame.session.visibilityState === 'visible') {
        state.wrist = null;
        state.root.visible = false;
        state.ray.visible = false; state.halo.visible = false;
        continue;
      }
      state.root.visible = Boolean(matrix) && frame.session.visibilityState === 'visible';
      if (!matrix || frame.session.visibilityState !== 'visible') {
        state.lastAim = null;
        this.nativePinches.delete(source);
        if (state.grabbing) state.pressConsumed = true;
        this.release(state);
        state.wrist = null;
        state.grabbing = false;
        state.selecting = false;
        state.lastPosition = null;
        continue;
      }
      this.tracked++;
      matrix.decompose(state.grip.position, state.grip.quaternion, state.grip.scale);
      state.lastPosition = state.grip.position.clone();
      state.grip.updateMatrixWorld(true);
      if (rayPose) {
        new THREE.Matrix4().fromArray(rayPose.transform.matrix).decompose(state.ray.position, state.ray.quaternion, state.ray.scale);
      }
      const selecting = source.hand ? grabbing : this.nativePinches.has(source) || Boolean(source.gamepad?.buttons[0]?.pressed);
      if (!grabbing) { this.release(state); state.pressConsumed = false; }
      let candidate = null;
      let pointed = null;
      let hit = null;
      if (!state.object && !state.pressConsumed) {
        if (rayPose) {
          this.raycaster.ray.origin.copy(state.ray.position);
          this.raycaster.ray.direction.set(0, 0, -1).applyQuaternion(state.ray.quaternion);
          hit = this.panel.hitTest?.(this.raycaster);
          pointed = this.pointed(this.raycaster.ray, hit?.distance ?? 2.1);
        }
        const near = this.nearest(state);
        candidate = near || pointed?.object;
        // Closing the fingers briefly perturbs the aim ray.
        if (candidate) {
          state.target = candidate;
          state.grace = 0.12;
        } else if (this.enabled && !hit && state.target && (state.grace -= dt) > 0 && !this.held.has(state.target)) {
          candidate = state.target;
        } else state.target = null;
        if (hit?.action && !candidate) hovered = hit.action;
        const ray = this.raycaster.ray;
        let target = !this.enabled && !hit && rayPose && this.placementTarget?.(ray);
        // Pinching can deflect a hand ray. Commit the dot shown just before
        // the press, provided the hand is still aiming in the same direction.
        if (source.hand && selecting && !state.selecting && target && state.lastAim &&
            target.distanceTo(state.lastAim) < 0.12 && Math.abs(target.y - state.lastAim.y) < 0.01) {
          target = state.lastAim;
        }
        state.lastAim = target || null;
        state.beam.scale.z = pointed?.distance ?? hit?.distance ?? (target ? ray.origin.distanceTo(target) : 1.5);
        state.cursor.visible = Boolean(hit || pointed || target);
        state.cursor.scale.setScalar(target ? 2 : 1);
        state.cursor.material.color.set(target ? '#68ffce' : '#ffffff');
        state.cursor.position.z = -state.beam.scale.z;
        if (grabbing && candidate) {
          this.grab(state, candidate, !near);
          state.target = null;
        } else if (rayPose && selecting && !state.selecting) {
          state.pressConsumed = this.panel.select(this.raycaster);
          if (!state.pressConsumed && !this.enabled) state.pressConsumed = Boolean(this.onSelect(ray, target));
        }
      }
      state.ray.visible = Boolean(rayPose) && !state.object && !state.pressConsumed && (!candidate || Boolean(pointed));
      state.halo.visible = Boolean(candidate || state.object);
      state.halo.material.color.set(state.object ? '#5de4ff' : '#63ffbd');
      if (candidate) {
        this.targeted = true;
        candidate.getWorldPosition(state.halo.position); state.halo.position.y += 0.01;
        state.halo.scale.setScalar(candidate.getWorldScale(new THREE.Vector3()).x * 0.25 / 0.075);
      }
      state.grabbing = grabbing; state.selecting = selecting;
      if (state.object) {
        let gripMatrix = state.grip.matrixWorld;
        if (state.remote) {
          const {start, center, pivot, matrix} = state.remote;
          const position = state.grip.position.clone().sub(start).multiplyScalar(1.35).add(center);
          position.sub(pivot.clone().applyQuaternion(state.grip.quaternion));
          gripMatrix = matrix.copy(gripMatrix).setPosition(position);
        }
        followGrip(state.object, gripMatrix, state.offset);
        const data = state.object.userData;
        if (data.nameSprite) data.nameSprite.visible = false;
        if (data.formulaSprite) data.formulaSprite.visible = false;
        state.halo.position.copy(state.object.localToWorld(new THREE.Vector3(0, 0.015, 0)));
        state.object.getWorldQuaternion(state.halo.quaternion);
        state.halo.rotateX(Math.PI / 2);
        state.halo.scale.setScalar(state.object.getWorldScale(new THREE.Vector3()).x * 0.23 / 0.075);
      } else state.halo.rotation.set(Math.PI / 2, 0, 0);
    }
    this.panel.setHover?.(hovered);
  }

  disposeSource(state) {
    state.root.removeFromParent();
    const geometries = new Set(); const materials = new Set();
    state.root.traverse((object) => { if (object.geometry) geometries.add(object.geometry); if (object.material) materials.add(object.material); });
    geometries.forEach((g) => g.dispose()); materials.forEach((m) => m.dispose());
  }
  dispose() { this.bindSession(null); this.releaseAll(); this.sources.forEach((s) => this.disposeSource(s)); this.sources.clear(); }
}
