import { appearanceFor, isSolid } from '../ai/appearance.js';
import { SolidBed } from './solids.js';
import { createLiquid } from './liquid.js';
import * as THREE from 'three';

export const BEAKER_HEIGHT = 0.62;
export const BEAKER_RADIUS = 0.23;

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.fill();
}

function createTextSprite(text, detail = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 176;
  const context = canvas.getContext('2d');

  context.fillStyle = 'rgba(12, 25, 46, 0.94)';
  if (!detail) roundedRect(context, 8, 8, 752, 160, 34);
  context.strokeStyle = 'rgba(190, 255, 229, 0.26)';
  context.lineWidth = 3;
  if (!detail) context.stroke();
  context.fillStyle = detail ? '#a7e7e6' : '#f4fbf7';
  context.font = `${detail ? 500 : 650} ${detail ? 72 : 70}px Inter, Arial, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 384, 89, 700);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(material);
  // Labels are visual-only. XR Blocks' controller raycaster does not attach a
  // camera to its internal rays, which Three.js sprites otherwise require.
  sprite.raycast = () => {};
  sprite.userData.ignoreReticleRaycast = true;
  sprite.scale.set(detail ? 0.58 : 0.64, detail ? 0.133 : 0.147, 1);
  sprite.renderOrder = 12;
  return sprite;
}

function replaceSprite(group, key, text, detail) {
  const oldSprite = group.userData[key];
  if (oldSprite) {
    group.remove(oldSprite);
    oldSprite.material.map?.dispose();
    oldSprite.material.dispose();
  }

  const sprite = createTextSprite(text, detail);
  const scale = group.scale.x;
  sprite.scale.x /= scale;
  sprite.scale.y /= scale;
  sprite.position.set(0, (detail ? 0.82 : 0.955) / scale, 0.02);
  group.add(sprite);
  group.userData[key] = sprite;
}

export function createBeaker({ scale = 1, name = 'Reactant', formula = '—' } = {}) {
  const group = new THREE.Group();
  group.scale.setScalar(scale);

  const vessel = new THREE.Group();
  group.add(vessel);

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xdffbff,
    transparent: true,
    opacity: 0.12,
    roughness: 0.08,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Approximate long softbox reflections in view space, including in passthrough.
  glassMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 eye = normalize(vViewPosition);
      float edge = pow(1. - abs(dot(eye, normal)), 3.);
      vec3 reflected = reflect(-eye, normal);
      float band = smoothstep(.86, .92, abs(reflected.x)) * (1. - smoothstep(.94, .985, abs(reflected.x)));
      float shine = edge * .62 + band * .18;
      outgoingLight = mix(outgoingLight, vec3(.72,.89,1.), .38 + .62 * edge);
      diffuseColor.a = .031 + shine;
      #include <opaque_fragment>`);
  };

  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(
      BEAKER_RADIUS,
      BEAKER_RADIUS * 0.88,
      BEAKER_HEIGHT,
      48,
      1,
      true,
    ),
    glassMaterial,
  );
  glass.position.y = BEAKER_HEIGHT / 2;
  glass.renderOrder = 8;
  vessel.add(glass);

  // Graduations and slender reflections make clear glass visible in passthrough.
  const markings = [];
  const point = (y, angle) => {
    const r = BEAKER_RADIUS * (0.89 + 0.12 * y / BEAKER_HEIGHT);
    return new THREE.Vector3(r * Math.sin(angle), y, r * Math.cos(angle));
  };
  for (let i = 0; i < 9; i++) {
    const y = 0.1 + i * 0.052;
    markings.push(point(y, -0.62), point(y, i % 2 ? -0.44 : -0.25));
  }
  for (const angle of [-1.21, 1.12, 1.15]) {
    markings.push(point(0.08, angle), point(0.57, angle));
  }
  const ticks = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(markings),
    new THREE.LineBasicMaterial({color: '#e1f7ff', transparent: true, opacity: 0.8}));
  ticks.renderOrder = 10;
  vessel.add(ticks);

  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0xe8ffff,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    emissive: 0x395464,
    roughness: 0.18,
  });
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(BEAKER_RADIUS, 0.014, 10, 48),
    rimMaterial,
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = BEAKER_HEIGHT;
  vessel.add(rim);

  const foot = rim.clone();
  foot.scale.set(0.885, 0.885, 0.66);
  foot.position.y = 0.019;
  vessel.add(foot);
  const baseMaterial = rimMaterial.clone();
  baseMaterial.opacity = 0.11;
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(BEAKER_RADIUS * 0.88, BEAKER_RADIUS * 0.88, 0.025, 48),
    baseMaterial,
  );
  base.position.y = 0.015;
  vessel.add(base);

  const contentMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xa8eee0,
    transparent: true,
    opacity: 0.82,
    roughness: 0.28,
    metalness: 0,
  });
  const liquid = createLiquid(vessel, contentMaterial);
  const { content, surface, setXRFill } = liquid;
  const bed = new SolidBed(vessel);
  const vapor = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.55, 24),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  vapor.visible = false;
  vapor.position.y = 0.315;
  vessel.add(vapor);
  const vertical = new THREE.Vector3(0, 1, 0);
  const appearance = appearanceFor({state:'liquid'});
  let amount = 1;
  const setAmount = value => {
    amount = value;
    liquid.setAmount(appearance.form === 'liquid' ? value : 0);
    vapor.visible = appearance.form === 'gas' && value > 0;
    if (vapor.visible) {
      vapor.material.color.copy(contentMaterial.color);
      vapor.material.opacity = Math.min(0.32, appearance.opacity * value);
    }
  };
  const updateLiquid = (up = vertical, mix = null) => {
    liquid.updateLiquid(up);
    bed.update(mix?.amount ?? amount, up, Boolean(mix), content.userData.level, mix?.age ?? 0, mix?.motion);
  };
  const setSubstance = (substance) => {
    const color = substance.color || '#a8eee0';
    contentMaterial.color.set(color);
    surface.material.color.set(color);
    contentMaterial.emissive.set(color).multiplyScalar(0.23);
    Object.assign(appearance, appearanceFor(substance));
    const solid = isSolid(appearance.form) ? substance : substance.residue;
    bed.configure(solid ? appearanceFor(solid) : null, solid?.color);
    contentMaterial.opacity = appearance.opacity;
    contentMaterial.roughness = appearance.roughness;
    setAmount(amount);
    replaceSprite(group, 'nameSprite', substance.name || 'Reactant', false);
    replaceSprite(group, 'formulaSprite', substance.formula || '—', true);
  };

  replaceSprite(group, 'nameSprite', name, false);
  replaceSprite(group, 'formulaSprite', formula, true);
  setAmount(1);

  group.userData.beaker = {
    vessel, bed, appearance,
    content,
    contentMaterial,
    setAmount,
    setSubstance,
    homePosition: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    falling: false,
    volume: 0,
    capacity: 1,
    ingredients: [0, 0],
    setXRFill,
    updateLiquid,
  };

  return group;
}

export function disposeBeaker(beaker) {
  beaker.traverse((object) => {
    if (object.isInstancedMesh) object.dispose();
    object.geometry?.dispose();
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    materials.forEach((material) => {
      material.map?.dispose();
      material.dispose();
    });
  });
}
