import * as xb from 'xrblocks';
import './style.css';
import { PRESETS } from './ai/presets.js';
import { interpretReaction } from './ai/interpretReaction.js';
import { ChemistryScene } from './scene/ChemistryScene.js';
import { createInterface } from './ui/interface.js';

const ui = createInterface();
let appReady = false;
let selected = PRESETS[0];
let revision = 0;
let immersive = false;

const chemistryScene = new ChemistryScene({
  onRequestReaction: interpretReaction,
  onPlaced: () => { ui.setPlaced(true); if (chemistryScene.quest) chemistryScene.quest.layoutChanged = true; ui.showStage('Lab positioned'); },
  onReactionStage: ui.showStage,
  onReactionComplete: reaction => { if (!immersive) ui.showReaction(reaction); },
  onXRChanged: active => {
    immersive = active;
    revision++;
    ui.questLabel.textContent = active ? 'Exit lab' : 'Enter lab';
    if (active) ui.stopCamera();
    else {
      select(chemistryScene.reaction || selected);
      requestAnimationFrame(resize);
    }
  },
});

function resize() {
  if (!appReady || immersive || xb.core.renderer.xr.isPresenting) return;
  const {width, height} = ui.stage.getBoundingClientRect();
  xb.core.renderer.setSize(width, height, false);
  xb.camera.aspect = width / height;
  xb.camera.fov = 42;
  xb.camera.updateProjectionMatrix();
  chemistryScene.placement.layout();
  chemistryScene.quest.layoutChanged = true;
}

function select(reaction) {
  revision++;
  selected = reaction;
  chemistryScene.prepare(reaction);
  ui.showReaction(reaction, false);
}

function play() {
  ui.setBusy(true);
  chemistryScene.startReaction(selected);
}

ui.canvas.addEventListener('pointerup', event => {
  if (!appReady || immersive || !chemistryScene.placement.enabled) return;
  chemistryScene.placeFromPointer(event, ui.canvas.getBoundingClientRect());
});
ui.repositionButton.onclick = () => {
  if (!appReady || immersive) return;
  const placement = chemistryScene.placement;
  placement.enabled = !placement.enabled;
  ui.setPlaced(!placement.enabled);
  ui.showStage(placement.enabled ? 'Click to place' : 'Lab positioned');
};

ui.form.onsubmit = async event => {
  event.preventDefault();
  if (!appReady || immersive || ui.input.disabled) return;
  const request = ui.input.value.trim();
  if (!request) return ui.showError('Enter two substances to mix.');
  const id = ++revision;
  ui.setBusy(true);
  ui.showStage('Preparing reaction…');
  try {
    const reaction = await interpretReaction(request);
    if (id !== revision) return;
    if (reaction.status === 'unsupported') throw new Error(reaction.reason);
    select(reaction);
    play();
  } catch (error) {
    if (id !== revision) return;
    ui.showStage('Ready');
    ui.setBusy(false);
    ui.showError(error.message);
  }
};

ui.presets.forEach((button, i) => {
  button.onclick = () => { if (appReady && !immersive) select(PRESETS[i]); };
});
ui.resetLab.onclick = () => { if (appReady && !immersive) select(selected); };
ui.play.onclick = play;
ui.setBusy(true);

async function start() {
  let immersiveSupported = false;
  try { immersiveSupported = Boolean(await navigator.xr?.isSessionSupported('immersive-ar')); } catch { /* Restricted browser. */ }

  const options = new xb.Options();
  options.canvas = ui.canvas;
  options.formFactor = immersiveSupported ? 'auto' : 'desktop';
  options.xrButton.enabled = false;
  // Our own entry control reports denied sessions, and hand tracking is an
  // optional feature so controller-only use remains possible.
  options.xrSessionMode = 'immersive-ar';
  options.webxrRequiredFeatures = ['local-floor'];
  options.webxrOptionalFeatures = ['hand-tracking', 'hit-test'];
  options.reticles.enabled = false;
  options.antialias = true;
  options.controllers.visualization = false;
  options.controllers.visualizeRays = false;
  options.simulator.environments = [
    {
      name: 'Webcam',
      scenePath: null,
      scenePlanesPath: null,
      navMeshPath: null,
    },
  ];
  options.simulator.deviceCamera.enabled = false;
  options.simulator.simulatorSettingsPanel.enabled = false;
  options.simulator.instructions.enabled = false;
  options.simulator.handPosePanel.enabled = false;

  xb.add(chemistryScene);

  try {
    await xb.init(options);
    appReady = true;
    resize();
    select(selected);
    window.addEventListener('resize', resize);
    new ResizeObserver(resize).observe(ui.stage);
    // This is a fixed tabletop experience, so desktop simulator navigation is
    // unnecessary. Disabling it prevents WASD/QE and arrow keys from moving
    // the camera while the user types a reaction request.
    if (xb.core.simulator.controls) xb.core.simulator.controls.enabled = false;
    const renderer = xb.core.renderer;
    renderer.xr.addEventListener('sessionstart', () => chemistryScene.onXRSessionStarted(renderer.xr.getSession()));
    renderer.xr.addEventListener('sessionend', () => chemistryScene.onXRSessionEnded());
    // Initialize finishes before users can request a session via this button.
    ui.enterQuest.disabled = !immersiveSupported;
    ui.questLabel.textContent = immersiveSupported ? 'Enter lab' : 'Desktop preview';
    ui.questHelp.textContent = immersiveSupported ? 'Enter the lab to mix by hand or with controllers.'
      : window.isSecureContext ? 'Open in Quest Browser for hands-on mixing.' : 'Quest requires HTTPS or USB-forwarded localhost.';
    ui.enterQuest.addEventListener('click', async () => {
      ui.enterQuest.disabled = true;
      let session;
      try {
        if (renderer.xr.isPresenting) await renderer.xr.getSession().end();
        else {
          session = await navigator.xr.requestSession('immersive-ar', {
            requiredFeatures: ['local-floor'],
            optionalFeatures: ['hand-tracking', 'hit-test'],
          });
          await renderer.xr.setSession(session);
        }
      } catch (error) {
        if (session) await session.end().catch(() => {});
        ui.showError(`Could not enter the immersive lab: ${error.message}. Allow the request and try again.`);
      } finally { ui.enterQuest.disabled = false; }
    });
  } catch (error) {
    console.error('XR Blocks failed to initialize:', error);
    ui.showError('The 3D lab could not start. Check WebGL support and reload.');
  }
}

start();
