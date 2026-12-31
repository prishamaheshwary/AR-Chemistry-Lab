import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const noise = n => THREE.MathUtils.euclideanModulo(Math.sin(n * 134.713) * 13929.7, 1);
export const solidCount = { metal: 4, chunks: 8, crystals: 85, powder: 245 };

export function solidGeometry(form) {
  const mesh = form === 'metal' ? new RoundedBoxGeometry(1.7, 1.22, 1.48, 2, 0.16)
    : form === 'crystals' ? new THREE.OctahedronGeometry(1)
    : new THREE.IcosahedronGeometry(1, form === 'chunks' ? 1 : 0);
  const p = mesh.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Make each facet irregular without splitting vertices along a shared edge.
    const s = 1 + 0.085 * Math.sin(4*x + 5*y - 3*z);
    p.setXYZ(i, x*s, y*s + 0.12*x*z, z*s);
  }
  mesh.computeVertexNormals();
  return mesh;
}

export function solidMaterial(form, color, roughness) {
  const metal = form === 'metal';
  const material = new THREE.MeshStandardMaterial({
    color, roughness, metalness: metal ? 0.54 : 0,
    flatShading: form !== 'powder', emissive: color, emissiveIntensity: metal ? 0.13 : 0.035,
  });
  if (form === 'powder') {
    material.emissiveIntensity = 0.22;
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float grain = fract(sin(dot(floor(vViewPosition.xy * 2200.), vec2(12.9898,78.233)))*43758.54);
        outgoingLight *= .86 + .22 * grain;
        #include <opaque_fragment>`);
    };
  }
  if (metal) {
    // Studio strip highlights and subtle tarnish, without an environment-map download.
    material.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec3 piecePoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\npiecePoint = position;');
      shader.fragmentShader = 'varying vec3 piecePoint;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>', `
        vec3 reflection = reflect(-normalize(vViewPosition), normal);
        float strip = abs(dot(reflection, normalize(vec3(.63,.51,.4))));
        float grain = fract(sin(dot(floor(piecePoint*93.),vec3(7.21,55.31,21.2)))*117.96);
        outgoingLight *= .81 + .14*grain + .07*sin(piecePoint.y*74.);
        outgoingLight += vec3(.65,.71,.8) * (.07 + .76*pow(strip,11.) + .25*pow(1.-abs(reflection.y),16.));
        #include <opaque_fragment>`);
    };
  }
  return material;
}

export function releaseMesh(mesh) {
  if (!mesh) return;
  mesh.removeFromParent();
  if (mesh.isInstancedMesh) mesh.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
}

export class SolidBed {
  constructor(vessel) {
    this.vessel = vessel;
    this.transform = new THREE.Object3D();
    this.gravity = new THREE.Vector3();
    this.orientation = new THREE.Quaternion();
    this.anchor = new THREE.Vector3();
  }

  configure(spec, color) {
    releaseMesh(this.pieces);
    releaseMesh(this.heap);
    this.pieces = this.heap = null;
    if (!spec) return;
    this.spec = spec;
    const {form, roughness} = spec;
    const pieces = new THREE.InstancedMesh(solidGeometry(form), solidMaterial(form, color, roughness), solidCount[form]);
    pieces.frustumCulled = false;
    pieces.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < pieces.count; i++) {
      pieces.setColorAt(i, new THREE.Color().setScalar(0.72 + 0.28 * noise(i + 5)));
    }
    this.vessel.add(pieces);
    this.pieces = pieces;
    if (form === 'powder' || form === 'crystals') {
      const profile = [[0,0],[0.19,0],[0.19,0.58],[0.13,0.73],[0.06,0.94],[0,1]];
      this.heap = new THREE.Mesh(new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)), 36),
        solidMaterial(form, color, 0.96));
      this.vessel.add(this.heap);
    }
  }

  update(amount, vertical, mixed, level, age, motion) {
    if (!this.pieces) return;
    const {form, behavior} = this.spec;
    const {pieces, heap, transform: p, gravity: g} = this;
    const floating = mixed && behavior === 'float';
    const lifetime = !mixed ? 1 : behavior === 'dissolve' ? Math.min(3, motion.duration * 0.38) : motion.duration;
    const remaining = mixed ? 1 - THREE.MathUtils.smoothstep(age, 0, lifetime) : 1;
    const fill = Math.min(1, amount / 0.55) * remaining;
    pieces.visible = fill > 0.001;
    if (heap) heap.visible = pieces.visible && !floating;
    if (!pieces.visible) return;
    this.vessel.getWorldQuaternion(this.orientation);
    g.copy(vertical).negate().applyQuaternion(this.orientation.invert());
    const tilt = THREE.MathUtils.smoothstep(-g.y, -0.29, 0.76);
    const slide = 1 - tilt;
    g.y = 0;
    g.normalize();
    const radius = 0.188 * Math.min(1, Math.sqrt(fill * 3));
    const height = 0.19 * Math.pow(fill, 0.65);
    if (heap) {
      heap.position.set(g.x * slide * 0.065, 0.032 + 0.30 * slide * slide, g.z * slide * 0.065);
      heap.scale.set(radius / 0.19 * (1 - 0.39 * slide), height, radius / 0.19 * (1 - 0.39 * slide));
    }
    const count = pieces.count = Math.ceil(solidCount[form] * (heap ? Math.sqrt(fill) : fill));
    for (let i = 0; i < count; i++) {
      const f = noise(i + 7), j = noise(i + 39);
      const angle = i * (form === 'metal' ? Math.PI / 2 : 2.39996) + (floating ? age * 0.47 + 0.11 * Math.sin(age + i) : 0);
      const r = heap ? radius * Math.sqrt(f) : form === 'metal' ? 0.104 : 0.118 * Math.sqrt((i + 1)/8);
      const size = (heap ? (form === 'powder' ? 0.005 : 0.021) : form === 'metal' ? 0.062 : 0.049)
        * (0.81 + j * 0.28) * Math.cbrt(remaining);
      const y = heap ? 0.033 + height * (1 - 0.43 * Math.sqrt(f)) : 0.037 + size * 0.79;
      const radial = r * (1 - slide * 0.7);
      const down = slide * (heap ? 0.09 : 0.108);
      p.position.set(Math.cos(angle) * radial + g.x * down,
        floating ? level + size * 0.08 + 0.004 * Math.sin(6 * age + i) :
          y + slide * slide * (0.21 + 0.22 * j), Math.sin(angle) * radial + g.z * down);
      p.rotation.set(j * 0.6, angle * 2, f * 0.45 + (floating ? 0.13 * Math.sin(age*4+i) : 0));
      p.scale.set(size, size * (form === 'crystals' ? 1.5 : 1), size);
      p.updateMatrix();
      pieces.setMatrixAt(i, p.matrix);
      if (!i) this.anchor.copy(p.position);
    }
    pieces.instanceMatrix.needsUpdate = true;
  }
}
