// These describe a visible outcome, not measured physical or chemical parameters.
export const FORMS = ['liquid', 'metal', 'chunks', 'crystals', 'powder', 'gas'];
export const BEHAVIORS = ['float', 'sink', 'dissolve'];
export const VISCOSITIES = ['thin', 'medium', 'thick'];
export const SOURCES = ['bulk', 'surface', 'solid'];
export const MOTION_LIMITS = {
  intensity: [0, 1], onset: [0, 2], duration: [1, 24],
  bubbleSize: [0, 1], froth: [0, 1], settling: [1, 24], grainSize: [0, 1],
};
const inRange = (v, [min, max]) => Number.isFinite(v) && v >= min && v <= max;
export const isSolid = form => ['metal', 'chunks', 'crystals', 'powder'].includes(form);

export function validAppearance(value) {
  return value && FORMS.includes(value.form) && BEHAVIORS.includes(value.behavior)
    && VISCOSITIES.includes(value.viscosity) && inRange(value.opacity, [0, 1])
    && inRange(value.roughness, [0, 1]);
}

export function validMotion(value) {
  return value && SOURCES.includes(value.source)
    && Object.entries(MOTION_LIMITS).every(([key, limits]) => inRange(value[key], limits));
}

export function appearanceFor(substance) {
  const { formula = '', state = '', name = '', appearance } = substance;
  const phase = state.toLowerCase();
  const solid = /solid|powder|granul|crystal|metal|^s$/.test(phase) || /\(s\)$/i.test(formula);
  const dissolved = /aqueous|solution|^aq$/.test(phase) || /\(aq\)$/i.test(formula);
  const lithium = !dissolved && (/^Li(?:\(s\))?$/.test(formula) || /^(?:solid )?lithium(?: metal)?$/i.test(name));
  let form = appearance?.form ?? 'liquid';
  if (dissolved) form = 'liquid';
  else if (lithium) form = 'metal';
  else if (solid && !isSolid(form)) {
    if (/metal/.test(phase) || /^(Na|K|Ca|Al|Zn|Cu|Fe|Mg|Ag|Sn|Pb)(\(s\))?$/.test(formula)) form = 'metal';
    else if (/powder|baking soda/i.test(phase + ' ' + name)) form = 'powder';
    else form = /crystal|granul/.test(phase) ? 'crystals' : 'chunks';
  } else if (/gas|vapo[u]?r|^g$/.test(phase) || /\(g\)$/i.test(formula)) form = 'gas';
  return {
    form, viscosity: appearance?.viscosity ?? 'thin',
    opacity: isSolid(form) ? 1 : appearance?.opacity ?? (form === 'gas' ? 0.08 : 0.32),
    behavior: lithium ? 'float' : appearance?.behavior ?? 'sink',
    roughness: appearance?.roughness ?? (form === 'metal' ? 0.32 : isSolid(form) ? 0.8 : 0.15),
  };
}

export function motionFor(reaction) {
  const defaults = { intensity: 0.55, onset: 0, duration: 9, source: 'bulk',
    bubbleSize: 0.42, froth: reaction.effect === 'foam' ? 0.9 : 0.15, settling: 6, grainSize: 0.5 };
  return validMotion(reaction.motion) ? reaction.motion : defaults;
}
