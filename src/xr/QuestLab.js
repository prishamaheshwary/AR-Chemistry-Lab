import { appearanceFor, isSolid, motionFor } from '../ai/appearance.js';
import * as THREE from 'three';
import { Playback, PourStream, PLAY_DURATION } from '../scene/Playback.js';
import { PRESETS } from '../ai/presets.js';
import { createReactionEffect, disposeReactionEffect, updateReactionEffect } from '../scene/effects.js';
import { SpatialPanel } from './SpatialPanel.js';
import { QuestInteraction } from './QuestInteraction.js';
import { UP, DOWN, pourRate, pouringLip, receiverIntersection, transferVolume } from './pouring.js';

export class QuestLab {
  constructor(lab, getRenderer, camera) {
    this.getRenderer = getRenderer;
    this.camera = camera;
    this.lab = lab;
    this.active = false;
    this.requestId = (this.requestId || 0) + 1;
    this.effects = new Map();
    this.session = null;
    this.hitTest = null;
    this.placement = false;
    this.head = new THREE.Vector3();
    this.initialPose = false;
    this.lastTime = null;
    this.reaction = null;
    this.panel = new SpatialPanel((action) => this.action(action));
    this.panel.visible = false;
    lab.add(this.panel);
    this.aimRings = Array.from({length: 3}, () => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.228, 0.244, 48),
        new THREE.MeshBasicMaterial({color: '#64ffd2', side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false}));
      ring.visible = false;
      ring.renderOrder = 16;
      lab.add(ring);
      return ring;
    });
    this.streams = Array.from({length: 3}, () => new PourStream());
    lab.add(...this.streams);
    this.previewStreams = [new PourStream(), new PourStream()];
    lab.labRoot.add(...this.previewStreams);
  }

  get beakers() { return [this.lab.leftBeaker, this.lab.rightBeaker, this.lab.centerBeaker]; }

  async enter(session) {
    if (this.active) return;
    this.active = true; this.session = session; this.initialPose = false; this.lastTime = null;
    this.savedCamera = { position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone() };
    this.savedTransform = { position: this.lab.labRoot.position.clone(), quaternion: this.lab.labRoot.quaternion.clone(), scale: this.lab.labRoot.scale.clone(), visible: this.lab.labRoot.visible };
    this.lab.labRoot.scale.setScalar(0.28);
    this.lab.labRoot.visible = true;
    this.panel.visible = true;
    this.getRenderer().localClippingEnabled = true;
    this.beakers.forEach((b) => b.userData.beaker.setXRFill(true));
    this.interaction = new QuestInteraction(this.lab, this.panel, () => this.beakers,
      (ray, target) => this.placeFromRay(ray, target), (ray) => this.placementTarget(ray));
    this.interaction.bindSession(session);
    this.load(this.lab.reaction || PRESETS[0]);
    this.beginPlacement();
    this.onVisibility = () => { if (session.visibilityState !== 'visible') {
      this.interaction?.releaseAll();
      this.interaction?.nativePinches.clear();
      this.interaction?.squeezes.clear();
    } };
    session.addEventListener('visibilitychange', this.onVisibility);
    // Unsupported hit testing is expected: manual placement always works.
    try {
      const viewer = await session.requestReferenceSpace('viewer');
      const source = await session.requestHitTestSource?.({ space: viewer });
      if (this.session !== session) source?.cancel(); else this.hitTest = source;
    } catch { /* Keep manual table-height placement. */ }
  }

  exit() {
    if (!this.active) return;
    this.stopPlayback();
    this.active = false;
    this.requestId = (this.requestId || 0) + 1;
    this.session?.removeEventListener('visibilitychange', this.onVisibility);
    this.session = null; this.hitTest?.cancel(); this.hitTest = null;
    this.interaction?.dispose(); this.interaction = null;
    this.clearEffects();
    this.panel.visible = false;
    this.streams.forEach(s => { s.visible = false; });
    this.aimRings.forEach(ring => { ring.visible = false; });
    this.beakers.forEach((b) => { b.quaternion.identity(); b.userData.beaker.setXRFill(false); });
    const saved = this.savedTransform;
    this.lab.labRoot.position.copy(saved.position); this.lab.labRoot.quaternion.copy(saved.quaternion); this.lab.labRoot.scale.copy(saved.scale); this.lab.labRoot.visible = saved.visible;
    this.lab.resetReaction();
    this.camera.position.copy(this.savedCamera.position); this.camera.quaternion.copy(this.savedCamera.quaternion);
    this.lab.callbacks.onReactionStage?.('Ready — choose a reaction to replay on desktop');
    this.lab.callbacks.onInteractiveReady?.();
  }

  clearEffects() {
    disposeReactionEffect(this.preparedEffect);
    this.preparedEffect = null;
    this.effects.forEach(entry => disposeReactionEffect(entry.effect));
    this.effects.clear();
  }

  load(reaction) {
    this.stopPlayback();
    this.requestId++;
    if (this.active) this.panel.closeEditor();
    this.interaction?.releaseAll(); this.clearEffects();
    this.streams.forEach(stream => { stream.visible = false; });
    this.lab.resetReaction(); this.lab.reaction = reaction; this.reaction = reaction;
    this.motion = motionFor(reaction);
    this.solidIndex = reaction.reactants.findIndex(r => isSolid(appearanceFor(r).form));
    this.completed = false;
    this.feedback = ''; this.holding = false;
    this.beakers.forEach((beaker, index) => {
      const parts = beaker.userData.beaker;
      beaker.quaternion.identity(); parts.falling = false; parts.velocity.set(0, 0, 0);
      parts.capacity = index === 2 ? 1.4 : 1;
      parts.volume = index === 2 ? 0 : 0.55;
      parts.ingredients = index === 0 ? [0.55, 0] : index === 1 ? [0, 0.55] : [0, 0];
      parts.setSubstance(index < 2 ? reaction.reactants[index] : { name: 'Mixing beaker', formula: 'Empty', color: reaction.startColor });
      parts.substanceKey = index < 2 ? `reactant:${index}` : 'empty';
      parts.setAmount(parts.volume / parts.capacity);
    });
    // Build the first particle population on selection, outside the pouring frame.
    this.preparedEffect = createReactionEffect(reaction.effect, this.lab.centerBeaker.userData.beaker.content, reaction);
    if (!this.active) return;
    this.panel.setPlacement(this.placement);
    if (this.interaction) this.interaction.enabled = !this.placement;
    this.panel.setText('Point at a beaker or reach for it. Hold a pinch or grip on green.', reaction);
    this.lab.callbacks.onInteractiveReady?.();
  }

  async prepareCustom() {
    if (this.panel.busy) return;
    const request = this.panel.input.trim();
    if (!request) { this.panel.editorState('Type the two substances first.'); return; }
    const id = ++this.requestId;
    this.panel.editorState('Asking Gemini… You can return to the lab to cancel.', true);
    try {
      if (!this.lab.callbacks.onRequestReaction) throw new Error('Custom reactions are unavailable in this preview.');
      const reaction = await this.lab.callbacks.onRequestReaction(request);
      if (!this.active || id !== this.requestId) return;
      if (reaction.status === 'unsupported') { this.panel.editorState(reaction.reason); return; }
      this.load(reaction);
    } catch (error) {
      if (this.active && id === this.requestId) this.panel.editorState(error.message || 'Could not prepare that reaction. Try again.');
    }
  }

  action(action) {
    if (action === 'custom') {
      if (this.playback) this.load(this.reaction);
      this.interaction.releaseAll();
      this.interaction.enabled = false;
      this.panel.openEditor();
    }
    if (action === 'generate') return this.prepareCustom();
    if (action === 'cancel') { this.requestId++; this.panel.closeEditor(); this.interaction.enabled = !this.placement; }

    if (action.startsWith('preset:')) this.load(PRESETS[Number(action.split(':')[1])]);
    if (action === 'reset') this.load(this.reaction);
    if (action === 'preview' && !this.placement && !this.panel.editing) {
      this.play(this.reaction);
    }
    if (action === 'place') this.beginPlacement();
    if (action === 'confirm' && this.placement) this.confirmPlacement();
    if (this.placement && (action === 'left' || action === 'right')) {
      this.yawOffset += (action === 'left' ? 1 : -1) * Math.PI / 12;
      this.faceViewer();
    }
    if (action === 'lower' || action === 'higher') {
      this.lab.labRoot.position.y = THREE.MathUtils.clamp(this.lab.labRoot.position.y + (action === 'higher' ? 0.05 : -0.05), 0.25, 1.5);
      this.manualHeight = true;
    }
    if (action === 'exit') this.session?.end().catch(() => this.panel.setText('Use the Quest menu to leave this session.'));
  }

  play(reaction) {
    this.load(reaction);
    this.panel.setInputHint('Playback · reset to resume grabbing');
    this.playback = new Playback(this.beakers, this.previewStreams);
    if (this.interaction) this.interaction.enabled = false;
    this.lastTime = null;
    this.lastStage = '';
    this.updatePlayback(0);
  }

  stopPlayback() {
    this.playback = null;
    this.previewStreams.forEach(stream => { stream.visible = false; });
  }

  updatePlayback(dt) {
    const stage = this.playback.step(dt);
    if (stage !== this.lastStage) {
      this.lastStage = stage;
      if (this.active) this.panel.setText(stage + '…');
      else this.lab.callbacks.onReactionStage?.(stage);
    }
    if (this.playback.elapsed >= PLAY_DURATION) {
      this.stopPlayback();
      this.completed = true;
      if (this.active) {
        this.interaction.enabled = true;
        this.panel.setText('Playback complete. Refill to mix by hand or play again.');
      }
      this.lab.callbacks.onReactionComplete?.(this.reaction);
    }
    this.updateContents(dt);
  }

  updateDesktop(time) {
    if (!this.reaction) return;
    const dt = this.lastTime === null ? 0 : THREE.MathUtils.clamp((time - this.lastTime) / 1000, 0, 0.1);
    this.lastTime = time;
    if (this.playback) this.updatePlayback(dt);
    else if (this.effects.size || this.layoutChanged) {
      this.updateContents(dt);
      this.layoutChanged = false;
    }
  }

  beginPlacement() {
    if (this.playback) this.load(this.reaction);
    this.interaction?.releaseAll();
    this.beakers.forEach((b) => { b.position.copy(b.userData.beaker.homePosition); b.quaternion.identity(); b.userData.beaker.falling = false; });
    this.panel.setPlacement(true);
    this.placement = true;
    this.initialPose = false;
    this.manualHeight = false;
    this.yawOffset = 0;
    this.surface = null;
    this.samples = 0;
    if (this.interaction) this.interaction.enabled = false;
    this.panel.setText('Point at your table and select, or adjust height and choose Place here.');
  }

  faceViewer() {
    const root = this.lab.labRoot;
    // The panel's readable front is local +Z. Ignore both head pitch and roll.
    const yaw = Math.atan2(this.head.x - root.position.x, this.head.z - root.position.z);
    root.rotation.set(0, yaw + this.yawOffset, 0);
  }

  confirmPlacement(point = null) {
    if (point) this.lab.labRoot.position.copy(point);
    if (this.initialPose) this.faceViewer();
    this.placement = false;
    this.panel.setPlacement(false);
    this.interaction.enabled = true;
    this.panel.setText('Point at a beaker or reach for it. Hold a pinch or grip on green.');
    this.syncPanel();
    this.lab.callbacks.onPlaced?.();
  }

  placementTarget(ray) {
    if (!this.placement || !this.initialPose || this.panel.editing) return null;
    const preview = this.lab.labRoot.position;
    // For low hands or distant rays, leave the preview available via the panel.
    if (ray.direction.y >= -0.06) return null;
    const point = ray.intersectPlane(new THREE.Plane(UP, -preview.y), new THREE.Vector3());
    if (!point) return null;
    const reach = Math.hypot(point.x - this.head.x, point.z - this.head.z);
    if (reach < 0.32 || reach > 1.15) return null;
    return point;
  }

  placeFromRay(ray, point = this.placementTarget(ray)) {
    if (!this.placement || !this.initialPose || this.panel.editing) return false;
    if (!point) return false;
    this.confirmPlacement(point);
    return true;
  }

  syncPanel() {
    const root = this.lab.labRoot;
    // Keep the text facing the viewer even when the tray is rotated by hand.
    this.panel.rotation.set(0, root.rotation.y - this.yawOffset, 0);
    const height = THREE.MathUtils.clamp(this.head.y - root.position.y - 0.09, 0.55, 0.85);
    this.panel.position.set(0, height, -0.26).applyQuaternion(this.panel.quaternion).add(root.position);
  }

  updatePlacement(frame, referenceSpace, dt) {
    if (!this.placement && this.initialPose) return;
    const viewer = frame.getViewerPose(referenceSpace);
    if (!viewer) return;
    const head = this.head.copy(viewer.transform.position);
    const root = this.lab.labRoot;
    if (!this.initialPose) {
      const rotation = new THREE.Quaternion().copy(viewer.transform.orientation);
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(rotation);
      if (Math.abs(forward.y) > 0.98) {
        forward.crossVectors(UP, new THREE.Vector3(1, 0, 0).applyQuaternion(rotation));
      }
      forward.y = 0;
      root.position.copy(head).addScaledVector(forward.normalize(), 0.58);
      root.position.y = THREE.MathUtils.clamp(head.y - 0.62, 0.4, 0.95);
      this.initialPose = true;
      this.faceViewer();
      this.syncPanel();
    }
    if (!this.placement || this.panel.editing) return;
    // Keep the controls still while adjusting the preview. Looking up at
    // Place must not discard the last tabletop or switch to a wall.
    if (this.hitTest && !this.manualHeight) {
      let found = false;
      for (const result of frame.getHitTestResults(this.hitTest)) {
        const pose = result.getPose(referenceSpace);
        if (!pose) continue;
        const normal = UP.clone().applyQuaternion(new THREE.Quaternion().copy(pose.transform.orientation));
        const p = pose.transform.position;
        const reach = Math.hypot(p.x - head.x, p.z - head.z);
        if (normal.y < 0.94 || p.y < 0.3 || p.y > head.y - 0.2 || reach < 0.32 || reach > 1.15) continue;
        if (!this.surface || this.surface.distanceTo(p) > 0.14) {
          this.surface = new THREE.Vector3().copy(p);
          this.samples = 0;
        }
        this.surface.lerp(p, 0.35);
        if (++this.samples >= 3 && root.position.distanceTo(this.surface) > 0.008) {
          root.position.lerp(this.surface, 1 - Math.exp(-dt * 14));
        }
        found = true;
        break;
      }
      if (!found) this.samples = 0;
    }
    this.faceViewer();
  }

  updateDrops(dt) {
    const scale = this.lab.labRoot.scale.x;
    for (const object of this.beakers) {
      const parts = object.userData.beaker;
      if (this.interaction.held.has(object) || !parts.falling) continue;
      parts.velocity.y -= 9.81 * dt;
      const velocity = parts.velocity.clone().applyQuaternion(this.lab.labRoot.quaternion.clone().invert()).divideScalar(scale);
      object.position.addScaledVector(velocity, dt);
      if (object.position.y <= 0) {
        object.position.y = 0; object.quaternion.identity(); parts.falling = false; parts.velocity.set(0, 0, 0);
        // A forgiving tabletop collision: dropped vessels settle upright.
        if (Math.abs(object.position.x) > 1.125 - 0.23 * object.scale.x || Math.abs(object.position.z) > 0.42 - 0.23 * object.scale.x) object.position.copy(parts.homePosition);
        for (const other of this.beakers) {
          if (other !== object && !this.interaction.held.has(other) && other.position.distanceTo(object.position) < 0.50) {
            object.position.copy(parts.homePosition);
            // If its home is occupied, choose an unoccupied resting slot.
            const free = this.beakers.map((b) => b.userData.beaker.homePosition).find((p) => this.beakers.every((b) => b === object || b.position.distanceTo(p) > 0.50));
            if (free) object.position.copy(free);
          }
        }
      }
    }
  }

  update(time, frame) {
    if (!this.active || !frame) return;
    const referenceSpace = this.getRenderer().xr.getReferenceSpace();
    if (!referenceSpace) return;
    const dt = this.lastTime === null ? 0 : Math.min((time - this.lastTime) / 1000, 0.04);
    this.lastTime = time;
    this.updatePlacement(frame, referenceSpace, dt);
    this.interaction.update(frame, referenceSpace, dt);
    if (!this.placement && !this.panel.editing && !this.playback) {
      const input = !this.interaction.tracked ? 'No tracking · show hands or wake controllers'
        : this.interaction.held.size ? 'Holding · tilt your wrist to pour'
        : this.interaction.targeted ? 'In range · hold pinch, trigger or grip'
        : 'Point at a beaker or reach toward it';
      this.panel.setInputHint(input);
    }
    if (frame.session.visibilityState !== 'visible') return;
    if (this.playback) return this.updatePlayback(dt);
    this.updateDrops(dt);
    const holding = this.interaction.held.size > 0;

    this.lab.labRoot.updateWorldMatrix(true, true);
    this.streams.forEach(s => { s.visible = false; });
    this.aimRings.forEach(ring => { ring.visible = false; });
    let spilled = false;
    let receiving = null, aimed = false;
    if (!this.placement) this.beakers.forEach((beaker, index) => {
      const parts = beaker.userData.beaker;
      const up = UP.clone().applyQuaternion(beaker.getWorldQuaternion(new THREE.Quaternion()));
      const rate = pourRate(up.y, parts.volume / parts.capacity, parts.appearance);
      if (!this.interaction.held.has(beaker) || parts.volume <= 0) return;
      const origin = pouringLip(beaker);
      const targets = this.beakers.filter((b) => b !== beaker).map((b) => ({ b, hit: receiverIntersection(origin, b) })).filter((t) => t.hit).sort((a, b) => b.hit.y - a.hit.y);
      const target = targets[0];
      if (target) {
        aimed = true;
        const ring = this.aimRings[index];
        ring.visible = true;
        ring.position.copy(target.b.localToWorld(new THREE.Vector3(0, 0.63, 0)));
        target.b.getWorldQuaternion(ring.quaternion);
        ring.rotateX(-Math.PI / 2);
        ring.scale.copy(target.b.getWorldScale(new THREE.Vector3()));
      }
      if (!rate) return;
      const result = transferVolume(parts, target?.b.userData.beaker, rate * dt);
      if (!result.removed) return;
      if (result.accepted > 0) receiving = target.b;
      const floorY = this.lab.labRoot.position.y;
      const end = target?.hit || origin.clone().addScaledVector(DOWN, Math.max(0.02, origin.y - floorY));
      const stream = this.streams[index];
      if (target) {
        const receiver = target.b.userData.beaker;
        const depth = (0.62 - 0.035 - 0.506 * receiver.volume / receiver.capacity);
        end.y -= depth * target.b.getWorldScale(new THREE.Vector3()).y;
      }
      // When the rim is immersed, transfer directly without an upward stream.
      if (origin.y > end.y) stream.draw(origin, end, parts.contentMaterial.color, time / 1000, 0.003 + rate * 0.008, 1, 0, Boolean(target), parts.appearance, this.lab.labRoot.scale.x);
      if (result.spilled > 0.00001) spilled = true;
    });
    this.updateContents(dt);
    if (!this.placement && !this.panel.editing) {
      const middle = this.lab.centerBeaker.userData.beaker;
      const destination = receiving?.userData.beaker || middle;
      let feedback = '';
      if (this.completed) {
        feedback = this.reaction.effect === 'none' ? 'Mixed. No visible change is expected.' : 'Both ingredients received. ' + this.reaction.title;
      } else if (spilled && !receiving) {
        feedback = 'Missed the opening or full. Aim for a green rim. Reset to refill.';
      } else if (destination.volume > 0.001) {
        const i = destination.ingredients[0] > destination.ingredients[1] ? 0 : 1;
        feedback = 'Received ' + this.reaction.reactants[i].name + '. Add ' + this.reaction.reactants[1-i].name + ' to the same beaker.';
      } else if (holding) {
        feedback = aimed ? 'Aligned. Tilt your wrist until you see a stream.' :
          'Lift above the middle beaker. Aim the low edge of the glass at its opening.';
      } else if (this.holding) feedback = 'Point or reach for a beaker and hold a pinch or grip.';
      if (feedback && feedback !== this.feedback) this.panel.setText(feedback);
      this.feedback = feedback;
      this.holding = holding;
    }
  }

  updateContents(dt) {
    const vertical = this.active ? UP : UP.clone().applyQuaternion(this.lab.labRoot.quaternion);
    this.beakers.forEach((beaker) => {
      const parts = beaker.userData.beaker;
      parts.setAmount(parts.volume / parts.capacity);
      if (parts.volume < 0.00001) {
        const previous = this.effects.get(beaker);
        if (previous) { disposeReactionEffect(previous.effect); this.effects.delete(beaker); }
        if (parts.substanceKey !== 'empty') {
          parts.setSubstance({ name: 'Empty beaker', formula: '—', color: this.reaction.startColor });
          parts.substanceKey = 'empty';
        }
      }
      const mixed = parts.ingredients.every((v) => v > 0.003);
      if (mixed && !this.effects.has(beaker)) {
        const effect = this.preparedEffect ?? createReactionEffect(this.reaction.effect, parts.content, this.reaction);
        this.preparedEffect = null;
        effect.productLiquid = parts.content;
        parts.vessel.add(effect.group);
        this.effects.set(beaker, { effect, elapsed: 0 });
        parts.substanceKey = 'mixture';
        const residue = this.reaction.reactants[this.solidIndex];
        parts.setSubstance({ name: 'Mixture', formula: this.reaction.products, color: this.reaction.startColor,
          state: this.reaction.productState, residue });
        if (residue) effect.anchor = parts.bed.anchor;
        if (!this.playback && !this.completed) { this.completed = true; this.lab.callbacks.onReactionComplete?.(this.reaction); }
      } else if (!mixed && parts.volume > 0 && !this.effects.has(beaker)) {
        const index = parts.ingredients[0] > parts.ingredients[1] ? 0 : 1;
        if (parts.substanceKey !== `reactant:${index}`) {
          parts.setSubstance(this.reaction.reactants[index]);
          parts.substanceKey = `reactant:${index}`;
        }
      }
      const entry = this.effects.get(beaker);
      if (entry) entry.elapsed += dt;
      const mix = entry && this.solidIndex >= 0 ? {
        amount: parts.ingredients[this.solidIndex],
        age: Math.max(0, entry.elapsed - this.motion.onset), motion: this.motion,
      } : null;
      if (mix && !isSolid(parts.appearance.form)) {
        const displaced = parts.bed.spec.behavior === 'float' ? 0.1 : 0.28;
        parts.setAmount((parts.volume - mix.amount * (1 - displaced)) / parts.capacity);
      }
      if (entry) {
        updateReactionEffect(entry.effect, dt);
        entry.effect.group.visible = entry.elapsed >= this.motion.onset && parts.volume > 0.005;
      }
      const showLabels = this.playback ? this.playback.elapsed > 7.42 : !this.interaction?.held.has(beaker);
      beaker.userData.nameSprite.visible = showLabels;
      beaker.userData.formulaSprite.visible = showLabels;
      parts.updateLiquid(vertical, mix);
    });

  }

  dispose() {
    this.exit(); this.panel.dispose();
    this.clearEffects();
    this.aimRings.forEach(ring => { ring.removeFromParent(); ring.geometry.dispose(); ring.material.dispose(); });
    [...this.streams, ...this.previewStreams].forEach(s => { s.removeFromParent(); s.dispose(); });
  }
}
