const waterLike = (opacity = 0.22) => ({
  form: 'liquid', opacity, roughness: 0.12, viscosity: 'thin', behavior: 'sink',
});
const cloud = (grainSize, settling) => ({
  intensity: 0.8, onset: 0.04, duration: 4, source: 'bulk', bubbleSize: 0, froth: 0, settling, grainSize,
});

// Offline examples keep the headset usable without an API key or network request.
export const PRESETS = [
  {
    version: 2, status: 'supported', title: 'Blue precipitate', motion: cloud(0.32, 12),
    reactants: [
      { name: 'Copper sulfate', formula: 'CuSO4(aq)', state: 'aqueous', appearance: waterLike(0.58), color: '#429dda' },
      { name: 'Sodium hydroxide', formula: 'NaOH(aq)', state: 'aqueous', appearance: waterLike(), color: '#eef4f3' },
    ],
    products: 'Cu(OH)2(s) + Na2SO4(aq)',
    equation: 'CuSO4(aq) + 2NaOH(aq) → Cu(OH)2(s) + Na2SO4(aq)',
    effect: 'precipitate', productState: 'suspension', startColor: '#75b9e5',
    productColor: '#dceff5', effectColor: '#57baff',
    explanation: 'A blue copper(II) hydroxide precipitate forms when the solutions meet.',
  },
  {
    version: 2, status: 'supported', title: 'Fizzing reaction',
    motion: { intensity: 0.84, onset: 0.05, duration: 9, source: 'bulk', bubbleSize: 0.42, froth: 0.52, settling: 6, grainSize: 0.5 },
    reactants: [
      { name: 'Vinegar', formula: 'CH3COOH(aq)', state: 'aqueous', appearance: waterLike(), color: '#eef2ed' },
      { name: 'Baking soda', formula: 'NaHCO3(s)', state: 'solid', color: '#f4f4f2',
        appearance: {form: 'powder', opacity: 1, roughness: 0.94, viscosity: 'thin', behavior: 'dissolve'} },
    ],
    products: 'CH3COONa(aq) + H2O(l) + CO2(g)',
    equation: 'CH3COOH(aq) + NaHCO3(s) → CH3COONa(aq) + H2O(l) + CO2(g)',
    effect: 'bubbles', productState: 'solution', startColor: '#eef2ed',
    productColor: '#e8efec', effectColor: '#ffffff',
    explanation: 'Carbon dioxide bubbles form when vinegar meets baking soda.',
  },
  {
    version: 2, status: 'supported', title: 'White precipitate', motion: cloud(0.84, 5),
    reactants: [
      { name: 'Silver nitrate', formula: 'AgNO3(aq)', state: 'aqueous', appearance: waterLike(), color: '#eef4f3' },
      { name: 'Sodium chloride', formula: 'NaCl(aq)', state: 'aqueous', appearance: waterLike(), color: '#eef4f3' },
    ],
    products: 'AgCl(s) + NaNO3(aq)',
    equation: 'AgNO3(aq) + NaCl(aq) → AgCl(s) + NaNO3(aq)',
    effect: 'precipitate', productState: 'suspension', startColor: '#eef4f3',
    productColor: '#e8ece8', effectColor: '#ffffff',
    explanation: 'Insoluble silver chloride forms a white precipitate.',
  },
];

export const DISSOLVED_SODA = {
  ...PRESETS[1], title: 'Dissolved baking soda',
  reactants: [PRESETS[1].reactants[0], {name: 'Baking soda solution', formula: 'NaHCO3(aq)',
    state: 'aqueous', color: '#edf3f1', appearance: waterLike()}],
  equation: PRESETS[1].equation.replace('NaHCO3(s)', 'NaHCO3(aq)'),
  motion: {...PRESETS[1].motion, intensity: 0.56, froth: 0.2, duration: 6},
};

export const LITHIUM_WATER = {
  version: 2, status: 'supported', title: 'Lithium and water',
  reactants: [
    {name: 'Water', formula: 'H2O(l)', state: 'liquid', color: '#e5f6ff', appearance: waterLike()},
    {name: 'Lithium', formula: 'Li(s)', state: 'solid', color: '#c9cdd2',
      appearance: {form: 'metal', opacity: 1, roughness: 0.36, viscosity: 'thin', behavior: 'float'}},
  ],
  equation: '2Li(s) + 2H2O(l) → 2LiOH(aq) + H2(g)', products: 'LiOH(aq) + H2(g)',
  effect: 'bubbles', productState: 'solution', startColor: '#e5f6ff',
  effectColor: '#ffffff', productColor: '#e5f6ff',
  motion: { intensity: 0.28, onset: 0.1, duration: 14, source: 'solid', bubbleSize: 0.24, froth: 0, settling: 6, grainSize: 0.5 },
  explanation: 'Silvery lithium floats and shrinks as hydrogen bubbles form at its surface.',
};
