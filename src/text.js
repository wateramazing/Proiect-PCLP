// Forma comuna pentru cautare: fara diacritice, litere mici, doar litere si cifre, cu spatii la capete.
function fold(text) {
  const clean = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return ` ${clean} `;
}

// Culorile se acorda cu substantivul ("geaca neagra"), dar magazinele scriu "Geaca (negru)".
const COLOR_FORMS = [
  ['negru', 'neagra', 'negre', 'negri'],
  ['alb', 'alba', 'albe', 'albi'],
  ['rosu', 'rosie', 'rosii'],
  ['albastru', 'albastra', 'albastre', 'albastri'],
  ['galben', 'galbena', 'galbene', 'galbeni'],
  ['gri'],
];

// Fiecare cuvant cautat devine o lista de variante; se potriveste daca apare oricare dintre ele.
function searchTerms(query) {
  return fold(query)
    .split(' ')
    .filter(Boolean)
    .map((word) => COLOR_FORMS.find((forms) => forms.includes(word))?.map((form) => ` ${form} `) || [word]);
}

module.exports = { fold, searchTerms };
