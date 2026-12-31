import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as xb from 'xrblocks';
import { createBeaker, disposeBeaker } from './createBeaker.js';
import { QuestLab } from '../xr/QuestLab.js';
import { LabPlacement } from './LabPlacement.js';
export class ChemistryScene extends xb.Script {
  constructor({ onPlaced, onReactionComplete, onReactionStage, onInteractiveReady, onXRChanged, onRequestReaction } = {}) {
    super();
    this.callbacks = { onPlaced, onReactionComplete, onReactionStage, onInteractiveReady, onXRChanged, onRequestReaction };

  }

  init() {
    this.labRoot = new THREE.Group();
    this.labRoot.name = 'Tabletop chemistry lab';
    this.labRoot.visible = false;
    // Keep the tabletop setup large enough to read comfortably in a desktop
    // camera view while still leaving room for the reaction panel.
    this.labRoot.scale.setScalar(1.75);
    this.add(this.labRoot);

    const tray = new THREE.Mesh(
      new RoundedBoxGeometry(2.29, 0.075, 0.88, 4, 0.036),
      new THREE.MeshStandardMaterial({
        color: 0x101d32,
        roughness: 0.66,
        metalness: 0.16,
        transparent: true,
        opacity: 0.94,
      }),
    );
    tray.position.set(0, -0.045, 0);
    tray.receiveShadow = true;
    this.labRoot.add(tray);

    const trayEdge = new THREE.Mesh(
      new RoundedBoxGeometry(2.31, 0.034, 0.9, 4, 0.017),
      new THREE.MeshStandardMaterial({
        color: 0x1d304c,
        emissive: 0x0c1529,
        roughness: 0.45,
      }),
    );
    trayEdge.position.set(0, -0.01, 0);
    this.labRoot.add(trayEdge);

    this.leftBeaker = createBeaker();
    this.centerBeaker = createBeaker({ scale: 1.12, name: 'Product', formula: '—' });
    this.rightBeaker = createBeaker();

    this.leftBeaker.position.set(-0.74, 0, 0);
    this.centerBeaker.position.set(0, 0, -0.02);
    this.rightBeaker.position.set(0.74, 0, 0);
    this.leftBeaker.userData.beaker.homePosition.copy(this.leftBeaker.position);
    this.centerBeaker.userData.beaker.homePosition.copy(this.centerBeaker.position);
    this.rightBeaker.userData.beaker.homePosition.copy(this.rightBeaker.position);
    this.labRoot.add(this.leftBeaker, this.centerBeaker, this.rightBeaker);
    for (const beaker of [this.leftBeaker, this.centerBeaker, this.rightBeaker]) {
      const pad = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.276, 64),
        new THREE.MeshBasicMaterial({color: beaker === this.centerBeaker ? '#68e3cd' : '#789fc9'}));
      pad.rotation.x = -Math.PI / 2;
      pad.position.copy(beaker.position);
      pad.position.y = 0.009;
      this.labRoot.add(pad);
    }

    const hemisphere = new THREE.HemisphereLight(0xd9fff3, 0x15211e, 2.5);
    const keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
    keyLight.position.set(-1.4, 2.6, 1.8);
    this.labRoot.add(hemisphere, keyLight);

    this.placement = new LabPlacement(this.labRoot, this.callbacks.onPlaced);
    this.resetReaction();
    this.quest = new QuestLab(this, () => xb.core.renderer, xb.camera);
    if (this.pendingSession) { this.onXRSessionStarted(this.pendingSession); this.pendingSession = null; }
  }

  onXRSessionStarted(session) {
    if (!this.quest) { this.pendingSession = session; return; }
    if (this.quest?.active) return;
    this.quest.enter(session);
    this.callbacks.onXRChanged?.(true);
  }

  onXRSessionEnded() {
    this.pendingSession = null;
    if (!this.quest?.active) return;
    this.quest.exit();
    this.callbacks.onXRChanged?.(false);
  }

  beginPlacement() {
    if (this.quest?.active) return this.quest.beginPlacement();
    this.placement.begin();
  }

  placeFromPointer(event, bounds) {
    if (this.quest?.active) return false;
    return this.placement.placeFromPointer(event, bounds);
  }

  resetReaction() {
    this.reactionRevision = (this.reactionRevision || 0) + 1;
    for (const beaker of [this.leftBeaker, this.rightBeaker, this.centerBeaker]) {
      beaker.position.copy(beaker.userData.beaker.homePosition);
      beaker.quaternion.identity();
      beaker.userData.nameSprite.visible = beaker.userData.formulaSprite.visible = true;
    }
  }

  prepare(reaction) {
    xb.core.renderer.localClippingEnabled = true;
    this.quest.load(reaction);
    for (const beaker of this.quest.beakers) beaker.userData.beaker.setXRFill(true);
    this.quest.updateContents(0);
  }

  startReaction(reaction) {
    if (this.quest.active) return this.quest.load(reaction);
    this.quest.play(reaction);
  }

  update(time, frame) {
    if (this.quest?.active) this.quest.update(time, frame);
    else this.quest?.updateDesktop(time);
  }

  dispose() {
    this.quest?.dispose();
    [this.leftBeaker, this.centerBeaker, this.rightBeaker]
      .filter(Boolean)
      .forEach(disposeBeaker);
    this.labRoot?.traverse((object) => {
      object.geometry?.dispose();
      if (Array.isArray(object.material)) {
        object.material.forEach((material) => material.dispose());
      } else {
        object.material?.dispose();
      }
    });
  }
}
