import * as THREE from 'three';

export class SpatialPanel extends THREE.Group {
  constructor(onAction) {
    super();
    this.onAction = onAction;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1200;
    this.canvas.height = 1000;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.55), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, side: THREE.DoubleSide }));
    this.add(this.mesh);
    this.highlight = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false}));
    this.highlight.visible = false;
    this.highlight.renderOrder = 2;
    this.add(this.highlight);
    this.editing = false; this.input = ''; this.busy = false; this.placement = false;
    this.editorMessage = 'Describe two substances. Point and trigger / pinch to type.';
    this.status = 'Grab a beaker, then tilt it over another.';
    this.title = 'Your chemistry bench';
    this.equation = '';
    this.explanation = 'Grip to hold • Trigger to select • Hands: pinch near a beaker';
    this.draw();
  }

  setText(status, reaction) {
    if (reaction) {
      this.title = reaction.title;
      this.equation = reaction.equation;
      this.explanation = reaction.explanation;
    }
    if (status === this.status && !reaction) return;
    this.status = status;
    this.draw();
  }

  setInputHint(text) {
    if (this.hint === text) return;
    this.hint = text;
    if (this.visible) this.draw();
  }

  setPlacement(value) { this.placement = value; this.draw(); }

  openEditor() { this.editing = true; this.busy = false; this.editorMessage = 'Describe two substances. Point and trigger / pinch to type.'; this.draw(); }
  closeEditor() { this.editing = false; this.busy = false; this.draw(); }
  editorState(message, busy = false) { this.editorMessage = message; this.busy = busy; this.draw(); }

  activate(action) {
    if (this.editing && action.startsWith('key:')) {
      if (this.busy) return;
      const key = action.slice(4);
      if (key === 'back') this.input = this.input.slice(0, -1);
      else if (key === 'clear') this.input = '';
      else if (this.input.length < 240) this.input += key === 'space' ? ' ' : key;
      this.draw(); return;
    }
    if (this.editing && this.busy && action !== 'cancel') return;
    this.onAction(action);
  }

  draw() {
    const ctx = this.canvas.getContext('2d');
    this.setHover(null);
    ctx.clearRect(0, 0, 1200, 1000);
    ctx.fillStyle = '#101d32';
    ctx.beginPath(); ctx.roundRect(3, 3, 1194, 994, 44); ctx.fill();
    ctx.strokeStyle = '#405b79'; ctx.lineWidth = 4; ctx.stroke();
    const write = (text, y, size, color, maxLines = 2) => {
      ctx.fillStyle = color; ctx.font = `600 ${size}px Arial`;
      const words = text.split(' '); let line = ''; let count = 0;
      for (let i = 0; i < words.length; i++) {
        const word = words[i];
        const next = line ? `${line} ${word}` : word;
        if (maxLines > 1 && ctx.measureText(next).width > 1100 && line) {
          ctx.fillText(line, 45, y); y += size * 1.3; line = word;
          if (++count >= maxLines - 1) { line = words.slice(i).join(' '); break; }
        } else line = next;
      }
      ctx.fillText(line, 45, y, 1100);
    };
    if (this.editing) {
      write('CUSTOM REACTION', 58, 30, '#6ff0c1', 1);
      write(this.editorMessage, 110, 28, '#ffffff', 3);
      ctx.fillStyle = '#091424'; ctx.fillRect(40, 220, 1120, 160);
      write(this.input || 'Example: vinegar and baking soda', 270, 32, this.input ? '#ffffff' : '#91aea0', 3);
      this.buttons = [];
      ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '+-(),.'].forEach((row, rowIndex) => {
        const width = 96; const gap = 14; const left = (1200 - row.length * (width + gap) + gap) / 2;
        [...row].forEach((key, i) => this.buttons.push([key, `key:${key}`, left + i * (width + gap), 410 + rowIndex * 80, width, 65]));
      });
      this.buttons.push(['Space', 'key:space', 40, 820, 540, 65], ['Backspace', 'key:back', 610, 820, 260, 65], ['Clear', 'key:clear', 900, 820, 260, 65],
        [this.busy ? 'Preparing…' : 'Prepare reaction', 'generate', 40, 910, 730, 65], ['Back to lab', 'cancel', 800, 910, 360, 65]);
    } else {
      write(this.placement ? '01    /    BENCH SETUP' : (this.hint || 'TABLETOP    /    CHEMISTRY'), 78, 31, '#69e6cf', 1);
      write(this.title, 155, 52, '#ffffff', 1);
      const row = (labels, y, h = 98) => {
        const width = (1120 - (labels.length - 1) * 20) / labels.length;
        labels.forEach(([label, action], i) => this.buttons.push([label, action, 40 + i * (width + 20), y, width, h]));
      };
      this.buttons = [];
      if (this.placement) {
        write('Aim the green dot and pinch or press the trigger.', 239, 36, '#ffffff', 1);
        write('Or adjust the preview and select Place lab here.', 300, 32, '#c0cfe5', 1);
        row([['Lower 5 cm', 'lower'], ['Raise 5 cm', 'higher'], ['↶  15°', 'left'], ['↷  15°', 'right']], 349);
        row([['Place lab here', 'confirm']], 468, 115);
        write('CHOOSE A REACTION', 663, 29, '#69e6cf', 1);
      } else {
        write(this.status, 226, 35, '#69e6cf', 2);
        write(this.equation, 347, 34, '#ffffff', 2);
        write(this.explanation, 463, 30, '#c0cfe5', 3);
        row([['Play animation', 'preview'], ['Refill & reset', 'reset']], 579, 103);
      }
      row([['Blue precipitate', 'preset:0'], ['Fizzing reaction', 'preset:1'], ['White precipitate', 'preset:2']], 704);
      row([['Custom reaction', 'custom'], ...this.placement ? [] : [['Move lab', 'place']], ['Exit lab', 'exit']], 824);
    }
    for (const [label, action, x, y, w, h] of this.buttons) {
      const primary = ['confirm', 'generate', 'preview'].includes(action);
      const active = action.startsWith('preset:') && label === this.title;
      ctx.fillStyle = primary ? '#69e6cf' : active ? '#185355' : '#233753';
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 17); ctx.fill();
      if (active) { ctx.strokeStyle = '#69e6cf'; ctx.stroke(); }
      ctx.fillStyle = primary ? '#09202a' : '#ffffff';
      ctx.font = '600 34px Arial'; ctx.textAlign = 'center';
      ctx.fillText(label, x + w / 2, y + h / 2 + 11, w - 22); ctx.textAlign = 'left';
    }
    this.texture.needsUpdate = true;
  }

  setHover(action) {
    const button = this.buttons?.find(b => b[1] === action);
    this.highlight.visible = Boolean(button);
    if (!button) return;
    const [, , x, y, w, h] = button;
    this.highlight.scale.set(w * 0.00055, h * 0.00055, 1);
    this.highlight.position.set((x + w / 2 - 600) * 0.00055, (500 - y - h / 2) * 0.00055, 0.001);
  }

  hitTest(raycaster) {
    this.updateWorldMatrix(true, true);
    const hit = raycaster.intersectObject(this.mesh)[0];
    if (!hit?.uv) return false;
    const x = hit.uv.x * 1200; const y = (1 - hit.uv.y) * 1000;
    const button = this.buttons.find(([, , bx, by, w, h]) => x >= bx && x <= bx + w && y >= by && y <= by + h);
    return {action: button?.[1], distance: hit.distance};
  }

  select(raycaster) {
    const hit = this.hitTest(raycaster);
    if (!hit) return false;
    if (hit.action) this.activate(hit.action);
    // The entire panel consumes a click, even between buttons.
    return true;
  }

  dispose() { this.highlight.geometry.dispose(); this.highlight.material.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.texture.dispose(); }
}
