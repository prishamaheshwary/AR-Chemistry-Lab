import { visualDemo } from './visualDemo.js';

import { PRESETS, DISSOLVED_SODA, LITHIUM_WATER } from './presets.js';

const normalize = name => name.trim().toLowerCase().replace(/\s+/g, ' ')
  .replace(/\((?:aq|s|l)\)$/,'').replace(/ solution$/, '').replace('sulphate','sulfate');

export function offlineReaction(request) {
  const text = normalize(request.replace(/\b(?:solid lithium|lithium metal)\b/gi, 'lithium')).replace(/^(mix|combine|react) /,'');
  const pair = text.split(/\s*(?:\+|,|\band\b|\bwith\b)\s*/).map(normalize);
  const result = [...PRESETS, LITHIUM_WATER].find(preset => {
    if (normalize(preset.title) === text) return true;
    if (pair.length !== 2) return false;
    const matches = (r, name) => normalize(r.name) === name || normalize(r.formula) === name;
    const [a,b] = preset.reactants;
    return (matches(a,pair[0]) && matches(b,pair[1])) || (matches(b,pair[0]) && matches(a,pair[1]));
  });
  if (result === PRESETS[1] && /baking soda solution|NaHCO3\(aq\)/i.test(request)) return DISSOLVED_SODA;
  return result;
}

export async function interpretReaction(request) {
  const demo = visualDemo(request) || offlineReaction(request);
  if (demo) return demo;
  const response = await fetch('/api/reaction', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({request}),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Start the local lab server to use Gemini.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not prepare the reaction.');
  return result;
}
