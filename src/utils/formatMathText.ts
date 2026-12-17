const LATEX_MAP: [RegExp, string][] = [
  [/\\longrightarrow/g, '→'],
  [/\\rightarrow/g, '→'],
  [/\\to\b/g, '→'],
  [/\\leftarrow/g, '←'],
  [/\\leftrightarrow/g, '⇄'],
  [/\\Rightarrow/g, '⇒'],
  [/\\Leftrightarrow/g, '⇔'],
  [/\\cdot/g, '×'],
  [/\\times/g, '×'],
  [/\\div/g, '÷'],
  [/\\pm/g, '±'],
  [/\\mp/g, '∓'],
  [/\\neq/g, '≠'],
  [/\\ne\b/g, '≠'],
  [/\\leq/g, '≤'],
  [/\\le\b/g, '≤'],
  [/\\geq/g, '≥'],
  [/\\ge\b/g, '≥'],
  [/\\approx/g, '≈'],
  [/\\equiv/g, '≡'],
  [/\\propto/g, '∝'],
  [/\\infty/g, '∞'],
  [/\\degree/g, '°'],
  [/\\circ/g, '°'],
  [/\\pi\b/g, 'π'],
  [/\\theta\b/g, 'θ'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\delta\b/g, 'δ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\lambda\b/g, 'λ'],
  [/\\mu\b/g, 'μ'],
  [/\\sigma\b/g, 'σ'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\phi\b/g, 'φ'],
  [/\\rho\b/g, 'ρ'],
  [/\\sum\b/g, '∑'],
  [/\\prod\b/g, '∏'],
  [/\\int\b/g, '∫'],
  [/\\partial\b/g, '∂'],
  [/\\in\b/g, '∈'],
  [/\\notin\b/g, '∉'],
  [/\\subset\b/g, '⊂'],
  [/\\cup\b/g, '∪'],
  [/\\cap\b/g, '∩'],
  [/\\forall\b/g, '∀'],
  [/\\exists\b/g, '∃'],
  [/\\sin\b/g, 'sin'],
  [/\\cos\b/g, 'cos'],
  [/\\tan\b/g, 'tan'],
  [/\\csc\b/g, 'csc'],
  [/\\sec\b/g, 'sec'],
  [/\\cot\b/g, 'cot'],
  [/\\log\b/g, 'log'],
  [/\\ln\b/g, 'ln'],
  [/\\exp\b/g, 'exp'],
  [/\\left\s*([()[\]|.]?)/g, '$1'],
  [/\\right\s*([()[\]|.]?)/g, '$1'],
  [/\\text\{([^{}]*)\}/g, '$1'],
  [/\\mathrm\{([^{}]*)\}/g, '$1'],
  [/\\mathbf\{([^{}]*)\}/g, '$1'],
];

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '-': '⁻',
  '+': '⁺',
  n: 'ⁿ',
  i: 'ⁱ',
};

function toSuperscript(expr: string): string {
  const clean = expr.trim();
  if (!clean) return '';
  if (/^[0-9\-+ni]+$/.test(clean)) {
    return clean
      .split('')
      .map((ch) => SUPERSCRIPT_MAP[ch] ?? ch)
      .join('');
  }
  return `^(${clean})`;
}

/**
 * Strips raw LaTeX delimiters and converts common math/science commands into
 * clean, human-readable Unicode text for React Native UI rendering.
 */
export function formatMathText(raw?: string | null): string {
  if (!raw) return '';
  let out = String(raw);

  // Strip display/inline math dollar delimiters and \( \) \[ \]
  out = out.replace(/\$\$([\s\S]*?)\$\$/g, '$1');
  out = out.replace(/\$([^$\n]+?)\$/g, '$1');
  out = out.replace(/\\\(|\\\)|\\\[|\\\]/g, '');

  // Convert \lim_{x \to a} -> lim (x -> a)
  out = out.replace(/\\lim_\{([^{}]+)\}/g, (_m, inner: string) => `lim (${inner.trim()})`);
  out = out.replace(/\\lim\b/g, 'lim');

  // Convert \sqrt[n]{x} and \sqrt{x}
  out = out.replace(/\\sqrt\[([^\]]+)\]\{([^{}]+)\}/g, '($1√($2))');
  for (let i = 0; i < 3; i += 1) {
    out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
  }

  // Convert \frac{a}{b} iteratively for simple nested fractions
  for (let i = 0; i < 4; i += 1) {
    const next = out.replace(
      /\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g,
      (_m, num: string, den: string) => {
        const n = num.trim();
        const d = den.trim();
        const nWrapped = n.length <= 3 && !/[+\-*/\s]/.test(n) ? n : `(${n})`;
        const dWrapped = d.length <= 3 && !/[+\-*/\s]/.test(d) ? d : `(${d})`;
        return `${nWrapped} / ${dWrapped}`;
      }
    );
    if (next === out) break;
    out = next;
  }

  for (const [pattern, replacement] of LATEX_MAP) {
    out = out.replace(pattern, replacement);
  }

  // Convert exponents ^{...} and ^2 / ^3 / ^-1
  out = out.replace(/\^\{([^{}]+)\}/g, (_m, exp: string) => toSuperscript(exp));
  out = out.replace(/\^(-?[0-9])/g, (_m, exp: string) => toSuperscript(exp));

  // Convert simple subscripts _{...} -> _...
  out = out.replace(/_\{([^{}]+)\}/g, (_m, sub: string) => `_${sub.trim()}`);

  // Strip stray LaTeX escapes and leftover braces around plain expressions
  out = out.replace(/\\([a-zA-Z]+)/g, '$1');
  out = out.replace(/\\([{}%&_#])/g, '$1');
  out = out.replace(/[{}]/g, '');

  // Normalize extra spaces
  out = out.replace(/[ \t]{2,}/g, ' ');
  return out.trim();
}
