import { PRESETS } from '../ai/presets.js';

const paths = {
  flask: 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8M10 17h1',
  camera: 'M3 6h4l2-3h6l2 3h4v14H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  move: 'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',
  reset: 'M4 5v6h6M4 11a8 8 0 1 1 1 6',
  play: 'M7 4v16l13-8z',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  quest: 'M3 8q0-3 4-3h10q4 0 4 3l1 8q0 4-5 2l-3-3h-4l-3 3q-5 2-5-2zM7 10v2M17 10v2',
  check: 'M4 12l5 5L20 6',
  bubbles: 'M12 16a5 5 0 1 1-10 0 5 5 0 1 1 10 0M21 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 18h.2M6 6h.2',
  crystal: 'M3 9l5-5h8l5 5-9 12zM3 9h18M12 21L9 9l3-5 3 5-3 12',
  snow: 'M12 2v20M3 7l18 10M3 17L21 7M9 4l3 3 3-3M9 20l3-3 3 3',
  spark: 'M10 4q0 9-8 9 8 0 8 9 0-9 8-9-8 0-8-9M19 2v6M16 5h6',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
const formula = text => text.replace(/(?<=[a-zA-Z)])\d+/g, digits =>
  [...digits].map(n => '₀₁₂₃₄₅₆₇₈₉'[n]).join(''));

export function createInterface() {
  const app = document.querySelector('#app');
  app.innerHTML = `
    <header>
      <h1>${icon('flask')}Tabletop Chemistry</h1>
      <button class="camera" aria-pressed="false">${icon('camera')}<span>Camera off</span></button>
      <button class="quest" disabled>${icon('quest')}<span>Checking Quest…</span></button>
    </header>
    <main>
      <section class="bench" aria-label="3D workbench">
        <div class="stage">
          <video autoplay playsinline muted hidden></video>
          <canvas class="xr-canvas"></canvas>
          <div class="tools"><span class="status" role="status">Starting lab…</span>
            <button class="move">${icon('move')}<span>Move lab</span></button>
          </div>
        </div>
        <section class="readout" aria-live="polite">
          <div class="eyebrow">Reaction equation</div>
          <p class="equation"></p><p class="explanation"></p>
        </section>
      </section>
      <aside>
        <h2>Reactions</h2>
        <div class="presets">${PRESETS.map((p, i) => `
          <button data-preset="${i}" aria-pressed="false">
            <span class="symbol">${icon(['crystal','bubbles','snow'][i])}</span>
            <span>${p.title}<small>${p.reactants.map(r => r.name).join(' + ')}</small></span>
            <span class="check">${icon('check')}</span>
          </button>`).join('')}
        </div>
        <form>
          <label for="request">${icon('spark')}Custom reaction</label>
          <div class="entry"><input id="request" placeholder="Enter two substances" maxlength="240" required autocomplete="off">
          <button title="Load custom reaction" aria-label="Load custom reaction">${icon('arrow')}</button></div>
          <small class="hint">Try “lithium + water” or “explosion” offline. Other custom requests go to Gemini.</small>
        </form>
        <div class="actions">
          <button class="play" disabled>${icon('play')}<span>Play reaction</span></button>
          <button class="reset" title="Reset and refill" aria-label="Reset and refill">${icon('reset')}</button>
        </div>
        <p class="help">Open in Quest Browser for hands-on mixing.</p>
      </aside>
    </main>
    <div class="notice" role="alert" hidden></div>`;
  const el = selector => app.querySelector(selector);
  const presets = [...app.querySelectorAll('[data-preset]')];
  const status = el('.status');
  const play = el('.play');
  const input = el('input');
  const form = el('form');
  let timer;
  function showError(message) {
    const notice = el('.notice');
    notice.hidden = false;
    notice.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => { notice.hidden = true; }, 6500);
  }
  function setBusy(busy) {
    input.disabled = el('form button').disabled = play.disabled = busy;
    presets.forEach(button => { button.disabled = busy; });
  }
  function showStage(label) {
    if (status.textContent !== label) status.textContent = label;
  }
  function showReaction(reaction, complete = true) {
    setBusy(false);
    el('.notice').hidden = true;
    presets.forEach((b,i) => b.setAttribute('aria-pressed', PRESETS[i] === reaction));
    el('.eyebrow').textContent = reaction.simulationOnly ? 'Fictional demo' :
      PRESETS.includes(reaction) ? 'Reaction equation' : reaction.title;
    el('.equation').textContent = formula(reaction.equation);
    el('.explanation').textContent = reaction.explanation;
    el('.play span').textContent = complete ? 'Replay reaction' : 'Play reaction';
    showStage(complete ? 'Reaction complete' : 'Ready to mix');
  }
  const video = el('video');
  const camera = el('.camera');
  function stopCamera() {
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    camera.setAttribute('aria-pressed', 'false');
    el('.camera span').textContent = 'Camera off';
  }
  camera.onclick = async () => {
    if (video.srcObject) return stopCamera();
    camera.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user'}});
      video.srcObject = stream;
      stream.getVideoTracks()[0].onended = stopCamera;
      await video.play();
      video.hidden = false;
      camera.setAttribute('aria-pressed', 'true');
      el('.camera span').textContent = 'Camera on';
    } catch {
      stopCamera();
      showError('Camera unavailable. Check browser permissions or keep using the 3D preview.');
    } finally { camera.disabled = false; }
  };
  window.addEventListener('pagehide', stopCamera);
  return {
    presets, form, input, play, stopCamera,
    canvas: el('canvas'), stage: el('.stage'), resetLab: el('.reset'),
    enterQuest: el('.quest'), questLabel: el('.quest span'), questHelp: el('.help'),
    repositionButton: el('.move'),
    setPlaced(placed) {
      el('.stage').classList.toggle('placing', !placed);
      el('.move span').textContent = placed ? 'Move lab' : 'Cancel';
    },
    setBusy, showStage, showReaction, showError,
  };
}
