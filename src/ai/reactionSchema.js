import { validMotion, validAppearance } from './appearance.js';

export const ALLOWED_EFFECTS = [
  'bubbles',
  'foam',
  'precipitate',
  'color_change',
  'none',
  'explosion',
  'flame',
];

export const ALLOWED_PRODUCT_STATES = [
  'aqueous',
  'liquid',
  'solid',
  'gas',
  'mixture',
  'solution',
  'suspension',
  'cloudy',
];

export const REACTION_INSTRUCTIONS = `
You translate a natural-language chemistry request into one small JSON object for an educational visualization.

Chemistry rules:
- Return JSON only. Do not use Markdown or code fences.
- Interpret the user's exact two substances, including whether a household substance is a dilute solution.
- Support scientifically plausible educational simulations, including energetic reactions. This is a virtual visualization, never a real-world procedure. If heat or ignition is essential, state that condition conceptually in the explanation; do not imply simply mixing always triggers it.
- Give each reactant its correct common name, formula, physical state, and realistic visible color under neutral lab lighting. Most aqueous solutions are colorless unless a dissolved species is actually colored.
- The equation is required and must conserve every atom and net charge. Include the smallest whole-number coefficients and state symbols such as (s), (l), (g), and (aq).
- Prefer a complete molecular equation with neutral formulas so its atom balance can be checked reliably.
- For ionic equations write charges as H^+, I^-, Fe^3+ or SO4^2- before the state symbol. Separate terms with " + ".
- Products, productState, colors, effect, and explanation must all agree with the equation.
- productState must be exactly one of: ${ALLOWED_PRODUCT_STATES.join(', ')}.
- Choose the single most prominent visible effect from: ${ALLOWED_EFFECTS.join(', ')}.
- Use explosion for a rapid energetic burst, flame for combustion, and distinguish these from ordinary fizzing. Never include recipes, quantities, concentrations, preparation steps, or instructions for causing a real explosion.
- Use bubbles or foam only when gas is produced, precipitate only when an insoluble solid forms, and color_change only for a genuine visible color change. Use none when there is no visible effect.
- startColor is the realistic color immediately after mixing; productColor is the final mixture color; effectColor is the real color of the gas bubbles, foam, or precipitate. All colors must be six-digit CSS hex values.
- Keep the explanation to one short sentence describing the observable evidence.
- Do not return JavaScript, Three.js code, shaders, or animation instructions.
- If there is no meaningful chemical reaction, the request asks for real-world explosive preparation or is unclear, a third reactant is missing, or the chemistry cannot be represented accurately, return the unsupported shape with a useful reason. Never invent products or a dramatic color.

Rendering contract, version 2:
- Describe each initial material separately. The physical state and formula suffix must agree. Preserve the user's choice of solid, dissolved or aqueous. Dissolved salts are liquids, never crystals. A dry powder must stay dry until contact.
- Every reactant needs appearance with form (liquid, metal, chunks, crystals, powder, gas), opacity (0..1), roughness (0..1), viscosity (thin, medium, thick), behavior (float, sink, dissolve). Choose the behavior of a solid on contact, use sink for liquids. Metals are opaque, irregular and reflective. Lithium metal is silver-gray, floats and gives localized gentle fizz in water. Colorless water has low opacity, not an opaque white fill.
- Include motion with all fields below. These are normalized illustration controls and animation seconds, not experimental predictions. intensity 0..1 controls activity, onset 0..2 is the delay after contact, duration 1..24 is the active interval. source is bulk, surface or solid. bubbleSize and froth are independent 0..1 values. settling is 1..24 seconds for the cloud to settle. grainSize is 0..1 from fine colloid to coarse aggregates.
- Reserve high intensity for visibly vigorous events. Sparse fine fizz, steady effervescence and a short rapid frothy surge should look different. Do not add foam to every gas-producing reaction. For unrelated fields use neutral defaults from the example, with froth 0 when absent. Never suggest how to increase intensity.
- For a precipitate describe the color of the suspended solid in effectColor and the liquid remaining after settling in productColor. A cloudy mixture can still contain transparent water.

Supported shape:
{
  "status": "supported",
  "version": 2,
  "title": "Vinegar and baking soda",
  "motion": {"intensity":0.83,"onset":0.05,"duration":8,"source":"bulk","bubbleSize":0.48,"froth":0.56,"settling":6,"grainSize":0.5},
  "reactants": [
    {"name": "White vinegar", "formula": "CH3COOH(aq)", "state": "aqueous", "color": "#eef2ed", "appearance":{"form":"liquid","opacity":0.24,"roughness":0.12,"viscosity":"thin","behavior":"sink"}},
    {"name": "Baking soda", "formula": "NaHCO3", "state": "solid", "color": "#f4f4f0", "appearance":{"form":"powder","opacity":1,"roughness":0.94,"viscosity":"thin","behavior":"dissolve"}}
  ],
  "products": "CH3COONa(aq) + H2O(l) + CO2(g)",
  "equation": "CH3COOH(aq) + NaHCO3(s) → CH3COONa(aq) + H2O(l) + CO2(g)",
  "effect": "bubbles",
  "productState": "mixture",
  "startColor": "#eef2ed",
  "productColor": "#e8efec",
  "effectColor": "#ffffff",
  "explanation": "Carbon dioxide gas is released, producing vigorous colorless bubbles."
}

Accuracy examples:
- Copper(II) sulfate(aq) + 2 sodium hydroxide(aq) forms blue copper(II) hydroxide(s) and sodium sulfate(aq); use precipitate with a blue effectColor.
- Silver nitrate(aq) + sodium chloride(aq) forms white silver chloride(s) and sodium nitrate(aq); use precipitate with a white effectColor.
- Iron(III) chloride(aq) + potassium thiocyanate(aq) forms a blood-red iron thiocyanate complex; use color_change with a pale yellow startColor and deep red productColor.
- Hydrochloric acid(aq) + sodium hydroxide(aq) makes sodium chloride(aq) and water(l), but both solutions remain colorless; use none, not a decorative color change.

Unsupported shape:
{"status": "unsupported", "reason": "A concise, useful reason."}
`.trim();

function isColor(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return false;

  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
    return /^#[0-9a-f]{6}$/i.test(value.trim());
  }

  return /^#[0-9a-f]{6}$/i.test(value.trim()) && CSS.supports('color', value.trim());
}

function addCount(target, element, amount) {
  target[element] = (target[element] || 0) + amount;
}

function parseFormula(formula) {
  const clean = formula
    .trim();
  if (!clean) return null;

  const totals = {};
  for (const hydratePart of clean.split(/[·.]/u)) {
    const hydrateMatch = hydratePart.match(/^(\d+)?(.+)$/u);
    if (!hydrateMatch) return null;
    const partMultiplier = Number(hydrateMatch[1] || 1);
    const source = hydrateMatch[2];
    const stack = [{}];
    let index = 0;

    while (index < source.length) {
      const char = source[index];
      if (char === '(' || char === '[') {
        stack.push({});
        index += 1;
        continue;
      }
      if (char === ')' || char === ']') {
        if (stack.length === 1) return null;
        index += 1;
        let digits = '';
        while (/\d/.test(source[index] || '')) digits += source[index++];
        const multiplier = Number(digits || 1);
        const group = stack.pop();
        for (const [element, count] of Object.entries(group)) {
          addCount(stack.at(-1), element, count * multiplier);
        }
        continue;
      }
      if (/[A-Z]/.test(char)) {
        let element = char;
        index += 1;
        while (/[a-z]/.test(source[index] || '')) element += source[index++];
        let digits = '';
        while (/\d/.test(source[index] || '')) digits += source[index++];
        addCount(stack.at(-1), element, Number(digits || 1));
        continue;
      }
      return null;
    }

    if (stack.length !== 1) return null;
    for (const [element, count] of Object.entries(stack[0])) {
      addCount(totals, element, count * partMultiplier);
    }
  }
  return totals;
}

function parseEquationSide(side) {
  const totals = {};
  let charge = 0;
  // A separator precedes another formula. Keep positive charges on the ion,
  // including in H+(aq), H^+ + OH^- and compact H++OH-.
  const terms = side.trim().split(/\+(?=\s*(?:\d|[A-Z]|\[|\([A-Z]))/u);
  if (!terms.length) return null;

  for (const term of terms) {
    const match = term.trim().match(/^(\d+)?\s*(.+)$/u);
    if (!match) return null;
    const coefficient = Number(match[1] || 1);
    const formula = match[2].replace(/\((?:aq|s|l|g)\)$/i, '').trim();
    // In NH4+ the 4 counts hydrogens. Require a caret for multivalent ions.
    const ion = formula.match(/(?:\^(\d*))?([+-])$/u);
    if (ion) {
      const magnitude = Number(ion[1] || 1);
      if (!Number.isSafeInteger(magnitude) || !magnitude) return null;
      charge += coefficient * magnitude * (ion[2] === '+' ? 1 : -1);
    }
    const atoms = parseFormula(ion ? formula.slice(0, ion.index) : formula);
    if (!atoms) return null;
    for (const [element, count] of Object.entries(atoms)) {
      addCount(totals, element, count * coefficient);
    }
  }
  return {totals, charge};
}

function isBalancedEquation(equation) {
  const normalized = equation.replace(/−/g, '-')
    .replace(/[₀-₉]/g, digit => String(digit.charCodeAt(0) - 0x2080))
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]*)([⁺⁻])/gu, (_, digits, sign) =>
      '^' + digits.normalize('NFKC') + (sign === '⁺' ? '+' : '-'));
  const sides = normalized.split(/→|->|=/u);
  if (sides.length !== 2) return false;
  const left = parseEquationSide(sides[0]);
  const right = parseEquationSide(sides[1]);
  if (!left || !right || left.charge !== right.charge) return false;
  const elements = new Set([...Object.keys(left.totals), ...Object.keys(right.totals)]);
  return [...elements].every((element) => left.totals[element] === right.totals[element]);
}

export function validateReaction(value) {
  if (!value || typeof value !== 'object' || !value.status) return false;

  if (value.status === 'unsupported') {
    return typeof value.reason === 'string' && value.reason.trim().length > 0;
  }

  if (value.status !== 'supported') return false;
  if (value.version !== undefined && value.version !== 2) return false;
  if ((value.version === 2 || value.motion !== undefined) && !validMotion(value.motion)) return false;
  if (!Array.isArray(value.reactants) || value.reactants.length !== 2) {
    return false;
  }

  if (
    typeof value.title !== 'string' ||
    typeof value.products !== 'string' ||
    typeof value.equation !== 'string' ||
    typeof value.explanation !== 'string' ||
    !isBalancedEquation(value.equation) ||
    !ALLOWED_EFFECTS.includes(value.effect) ||
    !ALLOWED_PRODUCT_STATES.includes(value.productState) ||
    !isColor(value.startColor) ||
    !isColor(value.productColor) ||
    !isColor(value.effectColor)
  ) {
    return false;
  }

  return value.reactants.every(
    (reactant) =>
      reactant &&
      ((value.version === undefined && reactant.appearance === undefined) || validAppearance(reactant.appearance)) &&
      typeof reactant.name === 'string' &&
      typeof reactant.formula === 'string' &&
      typeof reactant.state === 'string' &&
      isColor(reactant.color),
  );
}
