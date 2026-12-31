import * as THREE from 'three';
import * as xb from 'xrblocks';

export class LabPlacement {
  constructor(labRoot, onPlaced) {
    this.labRoot = labRoot;
    this.onPlaced = onPlaced;
    this.enabled = false;
    this.anchor = new THREE.Vector2(0.5, 0.755);
  }

  begin() { this.enabled = true; }

  layout() {
    const camera = xb.camera;
    const distance = 4;
    const height = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const width = height * camera.aspect;
    const scale = Math.min(width * 0.34, height * 0.46);
    const x = THREE.MathUtils.clamp(this.anchor.x, 1.32 * scale / width, 1 - 1.32 * scale / width);
    const y = THREE.MathUtils.clamp(this.anchor.y, 0.2 + 1.14 * scale / height, 0.87);
    camera.updateWorldMatrix(true, false);
    this.labRoot.position.set((x - 0.5) * width, (0.5 - y) * height, -distance).applyMatrix4(camera.matrixWorld);
    camera.getWorldQuaternion(this.labRoot.quaternion);
    this.labRoot.rotateX(0.23);
    this.labRoot.scale.setScalar(scale);
    this.labRoot.visible = true;
  }

  placeFromPointer(event, bounds) {
    if (!this.enabled) return false;
    this.anchor.set((event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height);
    this.layout();
    this.enabled = false;
    this.onPlaced?.();
    return true;
  }
}
