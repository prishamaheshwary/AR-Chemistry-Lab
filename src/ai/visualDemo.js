// A generic visual request has no chemical equation or real ingredients.
export function visualDemo(request) {
  if (!/^(?:(?:show|play|simulate)(?: me)? (?:an? )?)?(?:explosion|explosive reaction|explosive reactions)(?: (?:animation|demo))?[.!?]*$/i.test(request.trim())) return null;
  return {
    status: 'supported', simulationOnly: true, title: 'Virtual explosion demo',
    reactants: [
      { name: 'Virtual input A', formula: 'Animation input', state: 'liquid', color: '#83b8df' },
      { name: 'Virtual input B', formula: 'Animation input', state: 'liquid', color: '#edc685' },
    ],
    equation: 'Illustrative animation — no chemical equation',
    products: 'Virtual burst', effect: 'explosion', productState: 'mixture',
    startColor: '#edc685', productColor: '#777777', effectColor: '#ffb44b',
    explanation: 'A stylized energy-release animation using fictional inputs, not a prediction of real chemistry.',
  };
}
