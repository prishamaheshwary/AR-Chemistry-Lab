import * as THREE from 'three';

// Integrate horizontal chords through the circular cross section. The same
// displaced volume must fit below the waterline regardless of wrist angle.
const radius = 0.207, bottom = 0.035, top = 0.617;
const slices = Array.from({length: 48}, (_, i) => {
  const u = (i + 0.5) / 24 - 1;
  return { x: radius * u, weight: Math.sqrt(1 - u * u) };
});
const area = slices.reduce((sum, s) => sum + s.weight, 0);

export function fillLevel(upY, amount) {
  const slope = Math.sqrt(Math.max(0, 1 - upY * upY));
  const depth = (top - bottom) * Math.abs(upY);
  const base = Math.min(bottom * upY, top * upY);
  if (slope < 0.001) return base + depth * amount;
  let low = -radius * slope, high = depth + radius * slope;
  for (let i = 0; i < 13; i++) {
    const mid = (low + high) / 2;
    let sum = 0;
    for (const s of slices) {
      sum += s.weight * THREE.MathUtils.clamp((mid - s.x * slope) / Math.max(0.001, depth), 0, 1);
    }
    if (sum < area * amount) low = mid;
    else high = mid;
  }
  return base + (low + high) / 2;
}

// Intersect the actual walls with the free surface. Unlike a rotating disk,
// this cap stays inside the glass even when the opening is nearly sideways.
export function createLiquid(vessel, material) {
  const count = 48;
  const content = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, top - bottom, count), material);
  content.position.y = (bottom + top) / 2;
  content.renderOrder = 4;
  material.depthWrite = false;
  const plane = new THREE.Plane();
  const cap = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(3 * (count * 2 + 8)), 3);
  cap.setAttribute('position', positions);
  cap.setIndex(Array.from({length: count * 2 + 5}, (_, i) => [0, i + 1, i + 2]).flat());
  const surface = new THREE.Mesh(cap, new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, transparent: true, opacity: 0.79, depthWrite: false,
  }));
  surface.renderOrder = 5;
  surface.frustumCulled = false;
  // The highlight traces the real, clipped contact line even as it becomes elliptical.
  const boundary = new THREE.BufferGeometry();
  boundary.setAttribute('position', positions);
  const meniscus = new THREE.Line(boundary,
    new THREE.LineBasicMaterial({ color: 0xd5f7ff, transparent: true, opacity: 0.64, depthWrite: false }));
  meniscus.renderOrder = 7;
  meniscus.frustumCulled = false;
  surface.add(meniscus);
  vessel.add(content, surface);
  const ring = Array.from({length: count}, (_, i) => {
    const angle = i * 2 * Math.PI / count;
    return new THREE.Vector3(radius * Math.sin(angle), bottom, radius * Math.cos(angle));
  });
  const rim = ring.map(v => new THREE.Vector3(v.x, top, v.z));
  const intersections = Array.from({length: count * 2 + 6}, () => new THREE.Vector3());
  const normal = new THREE.Vector3(), pivot = new THREE.Vector3(), tangent = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), worldUp = new THREE.Vector3();
  const lastNormal = new THREE.Vector3();
  const highlight = new THREE.Color(0xe2faff);
  let lastAmount = -1, level = 0;
  let amount = 1;
  function setAmount(value) {
    amount = THREE.MathUtils.clamp(value * 0.87, 0, 0.98);
    content.userData.level = bottom + (top - bottom) * amount;
    content.visible = amount > 0.001;
    if (!content.visible) surface.visible = false;
  }
  function updateLiquid(vertical = null) {
    if (!content.visible) return;
    vessel.getWorldQuaternion(rotation);
    if (vertical) worldUp.copy(vertical);
    else worldUp.set(0, 1, 0);
    normal.copy(worldUp).applyQuaternion(rotation.invert());
    // Translation changes the world clipping plane but not the local cap.
    const rebuild = lastAmount !== amount || normal.distanceToSquared(lastNormal) > 1e-9;
    if (rebuild) level = fillLevel(normal.y, amount);
    pivot.copy(normal).multiplyScalar(level);
    plane.setFromNormalAndCoplanarPoint(worldUp.negate(), vessel.localToWorld(pivot));
    surface.material.color.copy(material.color).lerp(highlight, 0.18);
    surface.material.opacity = material.opacity * 0.9;
    if (!rebuild) {
      surface.visible = cap.drawRange.count >= 3;
      return;
    }
    lastAmount = amount;
    lastNormal.copy(normal);
    let n = 0;
    const cut = (a, b) => {
      const da = normal.dot(a) - level, db = normal.dot(b) - level;
      if ((da < 0) !== (db < 0)) intersections[n++].lerpVectors(a, b, da / (da - db));
    };
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      cut(ring[i], rim[i]);
      cut(ring[i], ring[next]);
      cut(rim[i], rim[next]);
    }
    surface.visible = n >= 3;
    if (!surface.visible) return;
    pivot.set(0, 0, 0);
    for (let i = 0; i < n; i++) pivot.add(intersections[i]);
    pivot.divideScalar(n);
    tangent.copy(intersections[0]).sub(pivot).normalize();
    const other = new THREE.Vector3().crossVectors(normal, tangent);
    const points = intersections.slice(0, n);
    for (const p of points) {
      p.angle = Math.atan2(other.dot(p) - other.dot(pivot), tangent.dot(p) - tangent.dot(pivot));
    }
    points.sort((a,b) => a.angle - b.angle);
    positions.setXYZ(0, pivot.x, pivot.y, pivot.z);
    for (let i = 0; i <= n; i++) {
      const p = points[i % n];
      positions.setXYZ(i + 1, p.x, p.y, p.z);
    }
    cap.setDrawRange(0, n * 3);
    boundary.setDrawRange(1, n + 1);
    positions.needsUpdate = true;
  }
  function setXRFill(enabled) {
    material.clippingPlanes = enabled ? [plane] : null;
    material.needsUpdate = true;
  }
  return { content, surface, setAmount, updateLiquid, setXRFill };
}
