import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { transferVolume, pourRate, receiverIntersection, followGrip, pouringLip } from '../src/xr/pouring.js';
import { QuestInteraction } from '../src/xr/QuestInteraction.js';
import { PRESETS } from '../src/ai/presets.js';
import { validateReaction } from '../src/ai/reactionSchema.js';

const vessel = (volume, ingredients, capacity = 1) => ({ volume, ingredients, capacity });
test('offline chemistry examples pass existing equation validation', () => {
  PRESETS.forEach((reaction) => assert.ok(validateReaction(reaction), reaction.title));
});
test('pouring requires tilt, and a nearly empty beaker needs more tilt', () => {
  assert.equal(pourRate(1, 1), 0);
  assert.equal(pourRate(0, 0), 0);
  assert.ok(pourRate(0.4, 0.9) > 0);
  assert.equal(pourRate(0.4, 0.1), 0);
});
test('pouring conserves ingredients and reports overflow instead of creating volume', () => {
  const source = vessel(0.6, [0.4, 0.2]);
  const target = vessel(0.9, [0.3, 0.6]);
  const result = transferVolume(source, target, 0.3);
  assert.ok(Math.abs(source.volume - 0.3) < 1e-9);
  assert.equal(target.volume, 1);
  assert.ok(Math.abs(result.spilled - 0.2) < 1e-9);
  assert.ok(Math.abs(target.ingredients.reduce((a, b) => a + b) - target.volume) < 1e-9);
  assert.ok(Math.abs(source.ingredients[0] - 0.2) < 1e-9);
});
test('a missed pour loses source contents without filling a receiver', () => {
  const source = vessel(0.1, [0.1, 0]);
  assert.deepEqual(transferVolume(source, null, 10), { removed: 0.1, accepted: 0, spilled: 0.1 });
  assert.equal(source.volume, 0);
  assert.deepEqual(source.ingredients, [0, 0]);
});
test('stream must hit a world-space opening above an upright receiver', () => {
  const parent = new THREE.Group(); parent.scale.setScalar(0.28); parent.position.set(1, 0.8, -2);
  const receiver = new THREE.Group(); parent.add(receiver);
  assert.ok(receiverIntersection(new THREE.Vector3(1, 1.2, -2), receiver));
  assert.equal(receiverIntersection(new THREE.Vector3(1.2, 1.2, -2), receiver), null);
  assert.equal(receiverIntersection(new THREE.Vector3(1, 0.9, -2), receiver), null);
  receiver.rotation.z = Math.PI / 2;
  assert.equal(receiverIntersection(new THREE.Vector3(1, 1.2, -2), receiver), null);
});
test('grab preserves world pose, orientation and scale under scaled/rotated parents', () => {
  const parent = new THREE.Group(); parent.scale.setScalar(0.28); parent.rotation.y = 0.8; parent.position.set(1, 0.9, -2);
  const object = new THREE.Group(); parent.add(object); object.position.set(0.7, 0, 0); object.scale.setScalar(1.12); object.updateWorldMatrix(true, false);
  const initial = object.matrixWorld.clone();
  const grip = new THREE.Matrix4().makeTranslation(1, 1, -2);
  const offset = grip.clone().invert().multiply(initial);
  followGrip(object, grip, offset);
  object.matrixWorld.elements.forEach((v, i) => assert.ok(Math.abs(v - initial.elements[i]) < 1e-9));
  const next = new THREE.Matrix4().compose(new THREE.Vector3(1.2, 1.1, -2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.7), new THREE.Vector3(1, 1, 1));
  followGrip(object, next, offset);
  const expected = next.clone().multiply(offset);
  object.matrixWorld.elements.forEach((v, i) => assert.ok(Math.abs(v - expected.elements[i]) < 1e-9));
});

function fixture() {
  const scene = new THREE.Scene(); const beakers = [];
  for (const x of [-0.15, 0.15]) {
    const b = new THREE.Group(); b.scale.setScalar(0.28); b.position.x = x;
    b.userData.beaker = { velocity: new THREE.Vector3() }; scene.add(b); beakers.push(b);
  }
  let selections = 0;
  const manager = new QuestInteraction(scene, { select: () => { selections++; return true; } }, () => beakers, () => {});
  const makeSource = (x) => ({ targetRayMode: 'tracked-pointer', gripSpace: { x }, targetRaySpace: { x }, gamepad: { buttons: [{ pressed: false }, { pressed: false }] } });
  const sources = [makeSource(-0.15), makeSource(0.15)];
  const frame = { session: { inputSources: sources, visibilityState: 'visible' }, getPose: (space) => ({ transform: { matrix: new THREE.Matrix4().makeTranslation(space.x, 0.08, 0).elements } }) };
  return { scene, beakers, manager, sources, frame, selections: () => selections };
}
test('two controllers hold independent beakers and disconnect releases ownership', () => {
  const f = fixture(); f.sources.forEach((s) => { s.gamepad.buttons[1].pressed = true; });
  f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 2);
  f.frame.session.inputSources = [f.sources[1]];
  f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 1);
  assert.equal(f.beakers[0].userData.beaker.falling, true);
  f.manager.dispose(); assert.equal(f.manager.held.size, 0);
});
test('lost tracking releases a held object and does not leave stale grab state', () => {
  const f = fixture(); f.sources[0].gamepad.buttons[1].pressed = true;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  f.frame.getPose = () => null;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 0);
  f.manager.dispose();
});
test('trigger selects panel once per press; placement suppresses near grabs', () => {
  const f = fixture(); f.manager.enabled = false;
  f.sources[0].gamepad.buttons.forEach((b) => { b.pressed = true; });
  f.manager.update(f.frame, {}, 0.016); f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 0); assert.equal(f.selections(), 1);
  f.manager.dispose();
});
test('hand pinch uses hysteresis and releases on lost joints', () => {
  const f = fixture();
  const source = f.sources[0]; source.hand = new Map(['thumb-tip', 'index-finger-tip', 'wrist'].map((n) => [n, n]));
  f.frame.session.inputSources = [source]; let distance = 0.02;
  f.frame.getJointPose = (joint) => {
    const x = -0.15 + (joint === 'index-finger-tip' ? distance : 0);
    return { transform: { position: { x, y: 0.08, z: 0 }, matrix: new THREE.Matrix4().makeTranslation(x, 0.08, 0).elements } };
  };
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  distance = 0.033; f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  distance = 0.065; f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 0);
  distance = 0.02; f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  f.frame.getJointPose = () => null;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  for (let i = 0; i < 15; i++) f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 0);
  f.manager.dispose();
});

// Canvas is only a label surface here. These lifecycle tests exercise scene
// transforms, disposal and per-vessel reaction state without a GPU or headset.
const context = new Proxy({ measureText: (text) => ({ width: text.length * 12 }) }, { get: (obj, key) => key in obj ? obj[key] : () => {} });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
const { createBeaker } = await import('../src/scene/createBeaker.js');
const { QuestLab } = await import('../src/xr/QuestLab.js');
function labFixture() {
  const lab = new THREE.Group(); lab.labRoot = new THREE.Group(); lab.add(lab.labRoot);
  lab.labRoot.scale.setScalar(1.75); lab.labRoot.position.set(1, 0.5, -2); lab.labRoot.visible = false;
  [lab.leftBeaker, lab.rightBeaker, lab.centerBeaker] = [createBeaker(), createBeaker(), createBeaker({ scale: 1.12 })];
  [lab.leftBeaker, lab.rightBeaker, lab.centerBeaker].forEach((b, i) => { b.position.set([-0.74, 0.74, 0][i], 0, 0); b.userData.beaker.homePosition.copy(b.position); lab.labRoot.add(b); });
  lab.resetReaction = () => { for (const b of [lab.leftBeaker, lab.rightBeaker, lab.centerBeaker]) b.position.copy(b.userData.beaker.homePosition); };
  let completions = 0; lab.callbacks = { onReactionComplete: () => completions++ };
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 1.6, 2);
  const renderer = { xr: { getReferenceSpace: () => ({}) } };
  const quest = new QuestLab(lab, () => renderer, camera);
  const session = new EventTarget(); session.inputSources = []; session.visibilityState = 'visible';
  session.requestReferenceSpace = async () => ({});
  session.requestHitTestSource = async () => { throw new Error('not supported'); };
  const frame = { session, getViewerPose: () => ({ transform: { position: { x: 0, y: 1.6, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } } }) };
  return { lab, camera, quest, session, frame, completions: () => completions };
}
test('Quest sessions can enter, place, exit and re-enter with desktop transforms restored', async () => {
  const f = labFixture(); const original = f.lab.labRoot.position.clone(); const camera = f.camera.position.clone();
  await f.quest.enter(f.session); f.quest.update(0, f.frame);
  assert.equal(f.quest.active, true); assert.equal(f.quest.placement, true);
  assert.equal(f.lab.labRoot.scale.x, 0.28);
  assert.equal(f.quest.hitTest, null);
  f.quest.confirmPlacement(); assert.equal(f.quest.interaction.enabled, true);
  f.camera.position.set(4, 5, 6); f.quest.exit();
  assert.equal(f.quest.active, false); assert.deepEqual(f.lab.labRoot.position, original);
  assert.deepEqual(f.camera.position, camera); assert.equal(f.lab.labRoot.visible, false);
  assert.equal(f.lab.leftBeaker.userData.beaker.contentMaterial.clippingPlanes, null);
  await f.quest.enter(f.session); f.quest.update(1000, f.frame);
  assert.equal(f.quest.active, true); f.quest.dispose();
});
test('reaction waits for both ingredients and reset removes effects and refills', async () => {
  const f = labFixture(); await f.quest.enter(f.session); f.quest.update(0, f.frame); f.quest.confirmPlacement();
  const source = f.lab.leftBeaker.userData.beaker; const other = f.lab.rightBeaker.userData.beaker; const target = f.lab.centerBeaker.userData.beaker;
  transferVolume(source, target, 0.1); f.quest.update(16, f.frame);
  assert.equal(f.quest.effects.size, 0); assert.equal(f.completions(), 0);
  assert.equal(target.substanceKey, 'reactant:0');
  transferVolume(other, target, 0.1); f.quest.update(32, f.frame);
  assert.equal(f.quest.effects.size, 1); assert.equal(f.completions(), 1);
  f.quest.update(48, f.frame); assert.equal(f.completions(), 1);
  transferVolume(target, null, target.volume); f.quest.update(64, f.frame);
  assert.equal(target.substanceKey, 'empty'); assert.equal(f.quest.effects.size, 0);
  f.quest.action('reset'); assert.equal(f.quest.effects.size, 0); assert.equal(target.volume, 0); assert.equal(source.volume, 0.55);
  f.quest.dispose();
});
test('an outstanding hit-test request is cancelled when its session has ended', async () => {
  const f = labFixture(); let resolveHit; let cancelled = false;
  f.session.requestHitTestSource = () => new Promise((resolve) => { resolveHit = resolve; });
  const entered = f.quest.enter(f.session);
  await Promise.resolve(); f.quest.exit();
  resolveHit({ cancel: () => { cancelled = true; } }); await entered;
  assert.equal(cancelled, true); assert.equal(f.quest.hitTest, null); f.quest.dispose();
});

test('squeezing before reaching the beaker still grabs once in range', () => {
  const f = fixture(); f.sources[0].gripSpace.x = -0.8;
  f.sources[0].gamepad.buttons[1].pressed = true;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 0);
  f.sources[0].gripSpace.x = -0.15;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  f.manager.dispose();
});
test('near trigger can grab and a placement-panel press cannot also grab', () => {
  const f = fixture(); f.sources[0].gamepad.buttons[0].pressed = true;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  f.manager.releaseAll(); f.manager.enabled = false;
  f.sources[0].gamepad.buttons[0].pressed = false; f.manager.update(f.frame, {}, 0.016);
  f.sources[0].gamepad.buttons[0].pressed = true; f.manager.update(f.frame, {}, 0.016);
  f.manager.enabled = true; f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 0);
  f.manager.dispose();
});
test('custom keyboard edits text and submits from inside the scene', async () => {
  const f = labFixture(); await f.quest.enter(f.session); f.quest.confirmPlacement();
  let request;
  f.lab.callbacks.onRequestReaction = async (value) => { request = value; return PRESETS[1]; };
  f.quest.action('custom'); assert.equal(f.quest.interaction.enabled, false);
  for (const char of 'vinegar') f.quest.panel.activate(`key:${char}`);
  f.quest.panel.activate('key:space'); f.quest.panel.activate('key:x'); f.quest.panel.activate('key:back');
  for (const char of 'and baking soda') f.quest.panel.activate(char === ' ' ? 'key:space' : `key:${char}`);
  await f.quest.action('generate');
  assert.equal(request, 'vinegar and baking soda'); assert.equal(f.quest.reaction, PRESETS[1]);
  assert.equal(f.quest.panel.editing, false); assert.equal(f.quest.interaction.enabled, true);
  f.quest.dispose();
});
test('custom errors remain editable and cancelled requests cannot change the lab', async () => {
  const f = labFixture(); await f.quest.enter(f.session);
  f.quest.action('custom'); f.quest.panel.input = 'something';
  f.lab.callbacks.onRequestReaction = async () => { throw new Error('Network unavailable'); };
  await f.quest.action('generate');
  assert.equal(f.quest.panel.busy, false); assert.equal(f.quest.panel.editing, true);
  assert.equal(f.quest.panel.editorMessage, 'Network unavailable');
  let resolve;
  f.lab.callbacks.onRequestReaction = () => new Promise((r) => { resolve = r; });
  const pending = f.quest.action('generate'); f.quest.action('cancel');
  resolve(PRESETS[2]); await pending;
  assert.equal(f.quest.reaction, PRESETS[0]); assert.equal(f.quest.interaction.enabled, false);
  assert.equal(f.quest.panel.placement, true);
  f.quest.dispose();
});
test('choosing a preset never hides the placement lock', async () => {
  const f = labFixture(); await f.quest.enter(f.session);
  f.quest.action('preset:1'); assert.equal(f.quest.panel.placement, true);
  assert.equal(f.quest.interaction.enabled, false);
  f.quest.action('confirm'); assert.equal(f.quest.panel.placement, false); assert.equal(f.quest.interaction.enabled, true);
  f.quest.dispose();
});


test('fingertips can grab without a wrist and tolerate a brief tracking dropout', () => {
  const f = fixture(); const source = f.sources[0];
  source.hand = new Map(['thumb-tip', 'index-finger-tip', 'wrist'].map(n => [n, n]));
  f.frame.session.inputSources = [source];
  const pose = (joint) => {
    if (joint === 'wrist') return null;
    const x = -0.15 + (joint === 'index-finger-tip' ? 0.03 : 0);
    return { radius: 0.008, transform: { position: { x, y: 0.08, z: 0 }, matrix: new THREE.Matrix4().makeTranslation(x, 0.08, 0).elements } };
  };
  f.frame.getJointPose = pose;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  f.frame.getJointPose = () => null;
  f.manager.update(f.frame, {}, 0.04); assert.equal(f.manager.held.size, 1);
  f.frame.getJointPose = pose;
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  f.frame.session.visibilityState = 'hidden';
  f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 0);
  f.manager.dispose();
});

test('native hand selection grabs when geometric pinch misses and cleans up on exit', () => {
  const f = fixture(); const source = f.sources[0];
  source.hand = new Map(['thumb-tip', 'index-finger-tip'].map(n => [n, n]));
  const session = new EventTarget(); session.inputSources = [source]; session.visibilityState = 'visible'; f.frame.session = session;
  f.frame.getJointPose = joint => {
    const x = -0.15 + (joint === 'index-finger-tip' ? 0.07 : 0);
    return { transform: { position: { x, y: 0.08, z: 0 }, matrix: new THREE.Matrix4().makeTranslation(x, 0.08, 0).elements } };
  };
  f.manager.update(f.frame, {}, 0.016);
  const send = type => { const e = new Event(type); e.inputSource = source; session.dispatchEvent(e); };
  send('selectstart'); f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 1);
  send('selectend'); f.manager.update(f.frame, {}, 0.016); assert.equal(f.manager.held.size, 0);
  f.manager.dispose(); send('selectstart'); assert.equal(f.manager.nativePinches.size, 0);
});

const { visualDemo } = await import('../src/ai/visualDemo.js');
const { createReactionEffect, updateReactionEffect, disposeReactionEffect } = await import('../src/scene/effects.js');
test('generic explosion is explicitly fictional and specific chemistry is not replaced', () => {
  assert.equal(visualDemo('show an explosion').simulationOnly, true);
  assert.equal(visualDemo('explosive reactions').effect, 'explosion');
  assert.equal(visualDemo('vinegar and baking soda'), null);
  assert.equal(visualDemo('sodium and water'), null);
});
test('energetic effect types validate and their particles animate then dispose', () => {
  for (const type of ['explosion', 'flame']) {
    assert.ok(validateReaction({ ...PRESETS[1], effect: type }));
    const effect = createReactionEffect(type, new THREE.Mesh(), PRESETS[1]);
    const before = effect.points.geometry.attributes.position.array.slice();
    updateReactionEffect(effect, 0.4, 0.2);
    assert.notDeepEqual(effect.points.geometry.attributes.position.array, before);
    assert.ok([...effect.points.geometry.attributes.position.array].every(Number.isFinite));
    if (type === 'explosion') { updateReactionEffect(effect, 3, 1); assert.equal(effect.points.material.opacity, 0); }
    const parent = new THREE.Group(); parent.add(effect.group); disposeReactionEffect(effect);
    assert.equal(parent.children.length, 0);
  }
});
test('animation preview mixes, animates, and replays without grabbing', async () => {
  const f = labFixture(); await f.quest.enter(f.session); f.quest.update(0, f.frame);
  f.quest.action('preview'); assert.equal(f.lab.centerBeaker.userData.beaker.volume, 0);
  f.quest.confirmPlacement(); f.quest.load(visualDemo('explosion'));
  let time = 0;
  const advance = frames => {
    for (let i = 0; i < frames; i++) f.quest.update(time += 32, f.frame);
  };
  f.quest.action('preview');
  advance(65);
  const center = f.lab.centerBeaker.userData.beaker;
  assert.ok(center.volume > 0 && center.volume < 0.45);
  assert.equal(f.quest.effects.size, 0);
  assert.equal(f.quest.interaction.enabled, false);
  assert.equal(f.quest.previewStreams[0].visible, true);
  advance(125);
  assert.equal(f.quest.effects.size, 1);
  const first = f.quest.effects.get(f.lab.centerBeaker).effect;
  assert.equal(first.type, 'explosion');
  advance(110);
  assert.equal(f.quest.interaction.enabled, true);
  assert.ok(Math.abs(center.volume - 0.9) < 1e-6);
  assert.equal(f.completions(), 1);
  f.quest.action('preview'); advance(185);
  assert.notEqual(f.quest.effects.get(f.lab.centerBeaker).effect, first);
  assert.equal(first.group.parent, null);
  f.quest.dispose();
});

test('release and reset block accidental re-grabs until the next squeeze', () => {
  const f = fixture();
  const button = f.sources[0].gamepad.buttons[1];
  button.pressed = true;
  f.manager.update(f.frame, {}, 0.016);
  f.manager.releaseAll();
  f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 0);
  button.pressed = false; f.manager.update(f.frame, {}, 0.016);
  button.pressed = true; f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 1);
  f.manager.dispose();
});

test('brief finger separation and wrist loss do not rotate or drop the glass', () => {
  const f = fixture();
  const source = f.sources[0];
  source.hand = new Map(['thumb-tip','index-finger-tip','wrist'].map(n => [n,n]));
  f.frame.session.inputSources = [source];
  let angle = null, gap = 0.02;
  f.frame.getJointPose = name => {
    if (name === 'wrist' && angle === null) return null;
    const position = { x: -0.15 + (name === 'index-finger-tip' ? gap : 0), y: 0.08, z: 0 };
    const matrix = new THREE.Matrix4().makeRotationZ(angle || 0).elements;
    return {transform: {position, matrix}};
  };
  const step = () => f.manager.update(f.frame, {}, 0.016);
  step(); angle = 1.7; step();
  const object = f.beakers[0];
  assert.ok(object.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  gap = 0.052; step(); gap = 0.02; step();
  assert.ok(f.manager.held.has(object));
  angle = 1.95; step();
  assert.ok(object.rotation.z > 0 && object.rotation.z < 0.25);
  const before = object.quaternion.clone();
  angle = null; step(); angle = -1.3; step();
  assert.ok(before.angleTo(object.quaternion) < 1e-6);
  gap = 0.09; step();
  assert.equal(f.manager.held.size, 0);
  assert.equal(object.userData.beaker.velocity.length(), 0);
  f.manager.dispose();
});

test('placement has one confirm, then only mixing controls, with accurate panel aiming', async () => {
  const f = labFixture();
  await f.quest.enter(f.session); f.quest.update(0, f.frame);
  const panel = f.quest.panel;
  const buttons = key => panel.buttons.filter(b => b[1] === key);
  assert.equal(buttons('confirm').length, 1);
  const [, , x, y, width, height] = buttons('confirm')[0];
  const origin = panel.localToWorld(new THREE.Vector3((x + width/2 - 600)*0.00055, (500-y-height/2)*0.00055, 0.5));
  const ray = new THREE.Raycaster(origin, new THREE.Vector3(0,0,-1));
  assert.equal(panel.hitTest(ray).action, 'confirm');
  panel.select(ray);
  assert.equal(buttons('confirm').length, 0);
  assert.equal(buttons('preview').length, 1);
  assert.equal(buttons('higher').length, 0);
  f.quest.dispose();
});

test('liquid surface stays horizontal and bounded inside tilted and inverted glass', () => {
  const beaker = createBeaker();
  const parts = beaker.userData.beaker;
  parts.setXRFill(true);
  parts.setAmount(0.55);
  for (const tilt of [0, 0.8, 1.2, Math.PI/2, 2.3, Math.PI]) {
    beaker.rotation.z = tilt;
    parts.updateLiquid();
    const cap = parts.vessel.children.find(c => c.renderOrder === 5);
    assert.ok(cap.visible);
    const points = cap.geometry.attributes.position;
    const plane = parts.contentMaterial.clippingPlanes[0];
    for (let i = 0; i < cap.geometry.drawRange.count / 3 + 2; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(points, i);
      assert.ok(Math.hypot(p.x, p.z) < 0.208 && p.y >= 0.034 && p.y < 0.618);
      assert.ok(Math.abs(plane.distanceToPoint(beaker.localToWorld(p))) < 1e-6);
    }
  }
});

test('reset during playback removes the stream and restores normal grabs', async () => {
  const f = labFixture();
  await f.quest.enter(f.session); f.quest.update(0, f.frame); f.quest.confirmPlacement();
  f.quest.action('preview');
  for (let i = 1; i < 60; i++) f.quest.update(i * 32, f.frame);
  assert.equal(f.quest.previewStreams[0].visible, true);
  f.quest.action('reset');
  assert.equal(f.quest.playback, null);
  assert.equal(f.quest.previewStreams[0].visible, false);
  assert.equal(f.quest.interaction.enabled, true);
  assert.equal(f.lab.centerBeaker.userData.beaker.volume, 0);
  f.quest.dispose();
});

test('point and trigger picks up distant glass, rotates in place and releases', () => {
  const f = fixture();
  const input = f.sources[0];
  f.frame.session.inputSources = [input];
  let angle = 0;
  f.frame.getPose = space => ({transform: {matrix: new THREE.Matrix4()
    .makeRotationZ(angle).setPosition(space.x, 0.08, 0.65).elements}});
  const step = () => f.manager.update(f.frame, {}, 0.016);
  step();
  assert.equal(f.manager.targeted, true);
  const object = f.beakers[0];
  const center = () => object.localToWorld(new THREE.Vector3(0, 0.31, 0));
  const start = center();
  input.gamepad.buttons[0].pressed = true;
  step();
  assert.ok(f.manager.held.has(object));
  angle = 1.4;
  step();
  assert.ok(start.distanceTo(center()) < 1e-6);
  input.gripSpace.x += 0.12;
  step();
  assert.ok(center().x - start.x > 0.12);
  input.gamepad.buttons[0].pressed = false;
  step();
  assert.equal(f.manager.held.size, 0);
  assert.equal(f.selections(), 0);
  f.manager.dispose();
});

test('a ray shift during a distant pinch keeps the highlighted target', () => {
  const f = fixture();
  const source = f.sources[0];
  source.hand = new Map(['thumb-tip','index-finger-tip'].map(n => [n,n]));
  f.frame.session.inputSources = [source];
  let gap = 0.08;
  f.frame.getJointPose = joint => ({transform: {position: {x: joint === 'thumb-tip' ? 0 : gap, y: 0.25, z: 0.55}}});
  f.frame.getPose = space => ({transform: {matrix: new THREE.Matrix4().makeTranslation(space.x,0.08,0.55).elements}});
  f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.targeted, true);
  source.targetRaySpace.x = -0.30;
  gap = 0.015;
  f.manager.update(f.frame, {}, 0.016);
  assert.ok(f.manager.held.has(f.beakers[0]));
  gap = 0.09;
  f.manager.update(f.frame, {}, 0.016);
  assert.equal(f.manager.held.size, 0);
  f.manager.dispose();
});

test('repeated manual second pours trigger exactly one reaction and reset releases resources', async () => {
  const f = labFixture();
  await f.quest.enter(f.session);
  f.quest.update(0, f.frame);
  f.quest.confirmPlacement();
  const target = f.lab.centerBeaker;
  let time = 0;
  for (let round = 0; round < 30; round++) {
    const preset = PRESETS[round % PRESETS.length];
    f.quest.load(preset);
    for (const source of [f.lab.leftBeaker, f.lab.rightBeaker]) {
      source.rotation.z = Math.PI / 2;
      const above = target.localToWorld(new THREE.Vector3(0, 0.62, 0));
      above.y += 0.08;
      source.position.add(above.sub(pouringLip(source)).divideScalar(f.lab.labRoot.scale.x));
      f.quest.interaction.held.set(source, {});
      for (let frame = 0; frame < 25; frame++) f.quest.update(time += 16, f.frame);
      assert.ok(f.quest.streams.some(stream => stream.visible));
      f.quest.interaction.held.delete(source);
      source.position.copy(source.userData.beaker.homePosition);
      source.quaternion.identity();
      assert.equal(f.quest.effects.size, source === f.lab.leftBeaker ? 0 : 1);
    }
    assert.equal(f.completions(), round + 1);
    const effect = f.quest.effects.get(target).effect;
    assert.equal(effect.type, preset.effect);
    assert.ok(effect.particles.instanceMatrix.array.every(Number.isFinite));
    let disposed = false;
    effect.particles.addEventListener('dispose', () => { disposed = true; });
    f.quest.action('reset');
    assert.ok(disposed);
    assert.equal(effect.group.parent, null);
    assert.equal(f.quest.effects.size, 0);
    assert.equal(f.quest.streams.some(stream => stream.visible), false);
    assert.ok(f.quest.active && f.quest.interaction.enabled);
  }
  f.quest.dispose();
});

test('slightly submerged and edge pours land and give feedback, then react', async () => {
  const f = labFixture();
  await f.quest.enter(f.session);
  f.quest.update(0, f.frame); f.quest.confirmPlacement();
  const center = f.lab.centerBeaker;
  const parts = center.userData.beaker;
  let time = 0;
  for (const [i, source] of [f.lab.leftBeaker, f.lab.rightBeaker].entries()) {
    source.rotation.z = Math.PI / 2;
    const aim = center.localToWorld(new THREE.Vector3(0, 0.62, 0));
    aim.y += i === 0 ? -0.04 : 0.065;
    if (i === 1) aim.x += 0.085;
    source.position.add(aim.sub(pouringLip(source)).divideScalar(0.28));
    f.quest.interaction.held.set(source, {});
    for (let n = 0; n < 25; n++) f.quest.update(time += 16, f.frame);
    assert.ok(f.quest.aimRings[i].visible);
    assert.ok(parts.ingredients[i] > 0.1);
    assert.match(f.quest.panel.status, i ? /Both ingredients received/ : /Received Copper sulfate/);
    f.quest.interaction.held.delete(source);
    source.position.copy(source.userData.beaker.homePosition);
    source.quaternion.identity();
  }
  assert.equal(f.completions(), 1);
  assert.equal(parts.substanceKey, 'mixture');
  assert.ok(parts.contentMaterial.opacity > 0.7);
  assert.ok(f.quest.effects.get(center).effect.group.visible);
  f.quest.dispose();
});

test('typed preset pairs work locally, and unknown pairs stay distinct', async () => {
  const { interpretReaction, offlineReaction } = await import('../src/ai/interpretReaction.js');
  assert.equal(await interpretReaction('CuSO4 + NaOH'), PRESETS[0]);
  assert.equal(await interpretReaction('baking soda and vinegar'), PRESETS[1]);
  assert.equal(await interpretReaction('silver nitrate with sodium chloride'), PRESETS[2]);
  assert.equal(offlineReaction('vinegar and copper sulfate'), undefined);
});

test('Gemini project billing errors are distinct from invalid keys', async () => {
  const { describeGeminiError } = await import('../geminiServer.js');
  const unavailable = describeGeminiError({status:403, message:'The Gemini API free tier is not available for this project.'});
  assert.equal(unavailable[1], 'FREE_TIER_UNAVAILABLE');
  assert.match(unavailable[2], /billing/);
  assert.equal(describeGeminiError({status:400, message:'API_KEY_INVALID'})[1], 'INVALID_KEY');
  assert.equal(describeGeminiError({status:403, message:'restricted'})[1], 'PERMISSION_DENIED');
});

const { LITHIUM_WATER, DISSOLVED_SODA } = await import('../src/ai/presets.js');
const { appearanceFor } = await import('../src/ai/appearance.js');
const { activityAt } = await import('../src/scene/effects.js');
const { offlineReaction: matchPair } = await import('../src/ai/interpretReaction.js');

test('all v2 examples specify bounded motion and phase-specific appearances', () => {
  for (const r of [...PRESETS, LITHIUM_WATER, DISSOLVED_SODA]) {
    assert.equal(r.version, 2);
    assert.ok(validateReaction(r));
    assert.equal(validateReaction({...r, motion: {...r.motion, intensity: 1.5}}), false);
    assert.equal(validateReaction({...r, motion: {...r.motion, duration: Infinity}}), false);
    const broken = structuredClone(r);
    broken.reactants[0].appearance.viscosity = 'unknown';
    assert.equal(validateReaction(broken), false);
  }
  assert.equal(matchPair('solid lithium and water'), LITHIUM_WATER);
  assert.equal(matchPair('Li(s) + H2O(l)'), LITHIUM_WATER);
  assert.equal(matchPair('vinegar + baking soda solution'), DISSOLVED_SODA);
});

test('inconsistent appearance cannot turn solid lithium into liquid', () => {
  const li = appearanceFor({state:'solid', formula:'Li(s)', appearance:{form:'liquid', opacity:0.2}});
  assert.equal(li.form, 'metal');
  assert.equal(li.opacity, 1);
  assert.equal(li.behavior, 'float');
  assert.equal(appearanceFor({state:'aqueous', formula:'LiCl(aq)', appearance:{form:'crystals'}}).form, 'liquid');
});

test('metal pours as pieces and floats on the product before disappearing', async () => {
  const f = labFixture();
  await f.quest.enter(f.session); f.quest.update(0, f.frame); f.quest.confirmPlacement();
  f.quest.play(LITHIUM_WATER);
  const metal = f.lab.rightBeaker.userData.beaker;
  assert.equal(metal.content.visible, false);
  assert.ok(metal.bed.pieces.visible);
  assert.equal(metal.bed.pieces.material.transparent, false);
  let time = 0;
  const advance = frames => {
    for (let n = 0; n < frames; n++) f.quest.update(time += 32, f.frame);
  };
  advance(175);
  const stream = f.quest.previewStreams[1];
  assert.ok(stream.visible && stream.grains.visible);
  assert.equal(stream.water.visible, false);
  advance(60);
  const target = f.lab.centerBeaker.userData.beaker;
  assert.ok(target.bed.pieces.visible);
  assert.ok(Math.abs(target.bed.anchor.y - target.content.userData.level) < 0.02);
  assert.ok(target.content.visible);
  assert.ok(metal.volume < 0.001);
  advance(400);
  assert.equal(target.bed.pieces.visible, false);
  f.quest.load(PRESETS[0]);
  assert.equal(target.bed.pieces, null);
  assert.equal(metal.bed.pieces, null);
  f.quest.dispose();
});

test('powder dissolves and solution switches back to liquid rendering', async () => {
  const f = labFixture();
  await f.quest.enter(f.session); f.quest.update(0, f.frame); f.quest.confirmPlacement();
  f.quest.load(PRESETS[1]);
  const source = f.lab.rightBeaker.userData.beaker;
  const center = f.lab.centerBeaker.userData.beaker;
  assert.ok(source.bed.heap);
  assert.equal(source.content.visible, false);
  transferVolume(source, center, 0.25);
  f.quest.updateContents(0.05);
  assert.ok(center.bed.heap.visible);
  assert.equal(center.content.visible, false);
  transferVolume(f.lab.leftBeaker.userData.beaker, center, 0.35);
  f.quest.updateContents(0.1);
  assert.ok(center.content.visible && center.bed.heap.visible);
  f.quest.updateContents(4);
  assert.equal(center.bed.heap.visible, false);
  f.quest.load(DISSOLVED_SODA);
  assert.equal(source.bed.heap, null);
  assert.equal(source.content.visible, true);
  f.quest.dispose();
});

test('gentle fizz and a frothy surge differ in strength and duration', () => {
  const mild = LITHIUM_WATER.motion, vigorous = PRESETS[1].motion;
  assert.equal(activityAt(mild, 0.05), 0);
  assert.ok(activityAt(vigorous, 1) > 2 * activityAt(mild, 1));
  assert.equal(activityAt(vigorous, 10), 0);
  assert.ok(activityAt(mild, 10) > 0);
  assert.ok(pourRate(0.15, 0.6, {viscosity:'thick'}) < pourRate(0.15, 0.6, {viscosity:'thin'}));
  assert.equal(pourRate(0.15, 0.6, {form:'metal'}), 0);
  assert.ok(pourRate(0.15, 0.6, {form:'powder'}) > 0);
});

test('ionic equations preserve charges, subscripts and term separators', () => {
  const valid = equation => validateReaction({...PRESETS[0], equation});
  assert.ok(valid('I2(aq) + C6H8O6(aq) → 2I^-(aq) + C6H6O6(aq) + 2H^+(aq)'));
  assert.ok(valid('I₂(aq) + C₆H₈O₆(aq) → 2I⁻(aq) + C₆H₆O₆(aq) + 2H⁺(aq)'));
  assert.ok(valid('NH4+(aq) + OH-(aq) → NH3(g) + H2O(l)'));
  assert.ok(valid('H++OH- -> H2O'));
  assert.ok(valid('Ba^2+(aq) + SO4^2-(aq) → BaSO4(s)'));
  assert.equal(valid('Ba^+(aq) + SO4^2-(aq) → BaSO4(s)'), false);
  assert.equal(valid('H^+ + OH^- → H2O2'), false);
});

test('side placement faces the viewer and Move lab recenters even looking straight down', async () => {
  const {quest, frame, session, lab} = labFixture();
  await quest.enter(session);
  quest.update(0, frame);
  const root = lab.labRoot;
  const ray = new THREE.Ray(new THREE.Vector3(0.58, 1.25, 0), new THREE.Vector3(0,-1,0));
  const dot = quest.placementTarget(ray);
  assert.ok(quest.placeFromRay(ray));
  assert.ok(root.position.equals(dot));
  const front = () => new THREE.Vector3(0,0,1).applyQuaternion(root.quaternion);
  assert.ok(front().x < -0.999);
  frame.getViewerPose = () => ({transform: {position: {x:1,y:1.5,z:1},
    orientation: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI/2, Math.PI, 0, 'YXZ'))}});
  quest.update(16, frame);
  assert.ok(root.position.equals(dot));
  quest.action('place');
  quest.update(32, frame);
  assert.ok(Math.abs(root.position.z - 1.58) < 1e-6);
  assert.ok(front().z < -0.999);
  quest.action('left');
  quest.action('confirm');
  assert.ok(Math.abs(root.quaternion.angleTo(quest.panel.quaternion) - Math.PI/12) < 1e-6);
  quest.dispose();
});

test('table preview skips walls, rejects spikes, survives looking up and honors height changes', async () => {
  const {quest, frame, session, lab} = labFixture();
  await quest.enter(session);
  quest.hitTest = {cancel() {}};
  const hit = (y, angle = 0) => ({getPose: () => ({transform: {
    position: {x: 0.35, y, z: -0.42},
    orientation: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0), angle),
  }})});
  let hits = [hit(0.6, Math.PI/2), hit(0.74)];
  frame.getHitTestResults = () => hits;
  quest.update(0, frame);
  const panel = quest.panel.position.clone();
  for (let i=1; i<=30; i++) quest.update(i*16, frame);
  const preview = lab.labRoot.position.clone();
  assert.ok(preview.distanceTo(new THREE.Vector3(0.35,0.74,-0.42)) < 0.01);
  hits = [hit(1.1)];
  quest.update(496, frame);
  hits = [];
  quest.update(512, frame);
  assert.ok(lab.labRoot.position.equals(preview));
  quest.action('higher');
  hits = [hit(0.74)];
  for (let i=33; i<=44; i++) quest.update(i*16, frame);
  assert.ok(panel.equals(quest.panel.position));
  quest.action('confirm');
  assert.equal(lab.labRoot.position.y, preview.y + 0.05);
  assert.ok(quest.panel.quaternion.angleTo(lab.labRoot.quaternion) < 1e-6);
  quest.dispose();
});
