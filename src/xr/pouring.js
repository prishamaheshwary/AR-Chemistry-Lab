import * as THREE from 'three';

export const UP = new THREE.Vector3(0, 1, 0);
export const DOWN = new THREE.Vector3(0, -1, 0);
export const BEAKER_HEIGHT = 0.62;
export const BEAKER_RADIUS = 0.23;

// A simple volume model, not a quantitative fluid/stoichiometry simulation.
export function pourRate(upDot, fillFraction, appearance = {}) {
  if (fillFraction <= 0) return 0;
  if (appearance.form === 'gas') return 0;
  if (appearance.form === 'metal' || appearance.form === 'chunks') return upDot < 0.06 ? 0.82 : 0;
  if (appearance.form === 'powder' || appearance.form === 'crystals') {
    return THREE.MathUtils.clamp((0.34 - upDot) * 1.7, 0, 0.74);
  }
  const mobility = { thin: 1, medium: 0.68, thick: 0.38 }[appearance.viscosity] ?? 1;
  const threshold = THREE.MathUtils.lerp(0.18, 0.86, fillFraction);
  return mobility * THREE.MathUtils.clamp((threshold - upDot) * 1.05, 0, 0.85);
}

export function pouringLip(beaker) {
  beaker.updateWorldMatrix(true, false);
  const orientation = beaker.getWorldQuaternion(new THREE.Quaternion());
  const gravity = DOWN.clone().applyQuaternion(orientation.invert());
  const radial = new THREE.Vector3(gravity.x, 0, gravity.z);
  if (radial.lengthSq() < 0.00001) radial.set(1, 0, 0);
  radial.normalize().multiplyScalar(BEAKER_RADIUS);
  radial.y = BEAKER_HEIGHT;
  return beaker.localToWorld(radial);
}

export function receiverIntersection(origin, receiver) {
  receiver.updateWorldMatrix(true, false);
  const center = receiver.localToWorld(new THREE.Vector3(0, BEAKER_HEIGHT, 0));
  const normal = UP.clone().applyQuaternion(receiver.getWorldQuaternion(new THREE.Quaternion()));
  // Don't fill a sideways or upside-down receiving vessel.
  if (normal.y < 0.65) return null;
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, center);
  // Project onto the opening even if a tracked hand dipped the lip inside it.
  // Allow a small tracking error at the edge and steer the stream inside.
  const height = plane.distanceToPoint(origin) / normal.y;
  const scale = receiver.getWorldScale(new THREE.Vector3()).x;
  if (height > 0.7 || height < -0.24 * scale) return null;
  const local = receiver.worldToLocal(origin.clone().addScaledVector(DOWN, height));
  const radius = Math.hypot(local.x, local.z);
  if (radius > BEAKER_RADIUS + Math.min(0.1, 0.025 / scale)) return null;
  const inner = BEAKER_RADIUS * 0.73;
  if (radius > inner) {
    local.x *= inner / radius;
    local.z *= inner / radius;
  }
  return receiver.localToWorld(local);
}

export function transferVolume(source, target, requested) {
  const removed = Math.min(source.volume, Math.max(0, requested));
  const accepted = target ? Math.min(removed, Math.max(0, target.capacity - target.volume)) : 0;
  if (source.volume > 0) {
    const fraction = removed / source.volume;
    source.ingredients.forEach((amount, index) => {
      const moved = amount * fraction;
      source.ingredients[index] -= moved;
      if (target) target.ingredients[index] += moved * (removed ? accepted / removed : 0);
    });
  }
  source.volume = Math.max(0, source.volume - removed);
  if (target) target.volume += accepted;
  return { removed, accepted, spilled: removed - accepted };
}

// Parent-space conversion preserves the grab offset even under a scaled lab root.
export function followGrip(object, gripMatrix, offset) {
  object.parent.updateWorldMatrix(true, false);
  const local = object.parent.matrixWorld.clone().invert().multiply(gripMatrix).multiply(offset);
  local.decompose(object.position, object.quaternion, object.scale);
  object.updateMatrixWorld(true);
}
