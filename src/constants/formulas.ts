export type FormulaSubjectId = 'mathematics' | 'physics' | 'chemistry';

export interface FormulaEntry {
  title: string;
  formula: string;
  note: string;
  grade: string;
}

export const OFFLINE_FORMULAS: Record<FormulaSubjectId, FormulaEntry[]> = {
  mathematics: [
    {
      title: 'Quadratic Formula',
      formula: 'x = (−b ± √(b² − 4ac)) / (2a)',
      note: 'For ax² + bx + c = 0 (a ≠ 0). Discriminant D = b² − 4ac.',
      grade: 'Grade 9–10',
    },
    {
      title: 'Slope & Distance Between Points',
      formula: 'm = (y₂ − y₁) / (x₂ − x₁)   |   d = √((x₂ − x₁)² + (y₂ − y₁)²)',
      note: 'Coordinate geometry between (x₁, y₁) and (x₂, y₂).',
      grade: 'Grade 10',
    },
    {
      title: 'Pythagorean & Trig Identities',
      formula: 'sin²θ + cos²θ = 1   |   1 + tan²θ = sec²θ',
      note: 'Fundamental identities used across Grade 10–12 trigonometry.',
      grade: 'Grade 10–12',
    },
    {
      title: 'Law of Sines & Cosines',
      formula: 'a / sin A = b / sin B = c / sin C   |   c² = a² + b² − 2ab cos C',
      note: 'Solve any triangle with sides a, b, c and opposite angles A, B, C.',
      grade: 'Grade 11',
    },
    {
      title: 'Arithmetic & Geometric Series',
      formula: 'Sₙ = (n/2)(a₁ + aₙ)   |   Sₙ = a₁(1 − rⁿ) / (1 − r)',
      note: 'Arithmetic nth term: aₙ = a₁ + (n−1)d; Geometric: aₙ = a₁rⁿ⁻¹.',
      grade: 'Grade 12',
    },
    {
      title: 'Logarithm Laws',
      formula: 'log(xy) = log x + log y   |   log(x/y) = log x − log y   |   log(xⁿ) = n log x',
      note: 'Change of base: logₐ(x) = ln(x) / ln(a).',
      grade: 'Grade 10–11',
    },
    {
      title: 'Derivatives & Power Rule',
      formula: 'd/dx (xⁿ) = n·xⁿ⁻¹   |   (uv)′ = u′v + uv′',
      note: 'Chain rule: d/dx [f(g(x))] = f′(g(x)) · g′(x).',
      grade: 'Grade 12',
    },
    {
      title: 'Permutations & Combinations',
      formula: 'P(n, r) = n! / (n − r)!   |   C(n, r) = n! / (r!(n − r)!)',
      note: 'Order matters for P(n, r); order does not matter for C(n, r).',
      grade: 'Grade 11–12',
    },
  ],
  physics: [
    {
      title: 'Equations of Uniform Acceleration',
      formula: 'v = u + at   |   s = ut + ½at²   |   v² = u² + 2as',
      note: 'u = initial velocity, v = final velocity, a = acceleration, s = displacement.',
      grade: 'Grade 9–11',
    },
    {
      title: 'Newton’s Second Law & Momentum',
      formula: 'F = ma   |   p = mv   |   Impulse J = F·Δt = Δp',
      note: 'Total linear momentum is conserved in isolated collisions.',
      grade: 'Grade 9–11',
    },
    {
      title: 'Work, Kinetic & Potential Energy',
      formula: 'W = F·d·cos θ   |   KE = ½mv²   |   PE = mgh',
      note: 'Power P = W / t = F·v (measured in Watts, J/s).',
      grade: 'Grade 10–11',
    },
    {
      title: 'Centripetal Force & Gravitation',
      formula: 'Fc = mv² / r   |   Fg = G(m₁m₂) / r²',
      note: 'G = 6.67 × 10⁻¹¹ N·m²/kg², g ≈ 9.8 m/s².',
      grade: 'Grade 11',
    },
    {
      title: 'Wave Speed & Snell’s Law',
      formula: 'v = fλ   |   n₁ sin θ₁ = n₂ sin θ₂',
      note: 'Refractive index n = c / v, where c = 3.0 × 10⁸ m/s.',
      grade: 'Grade 10–12',
    },
    {
      title: 'Ohm’s Law & Electrical Power',
      formula: 'V = IR   |   P = VI = I²R = V² / R',
      note: 'Series R = R₁ + R₂; Parallel 1/R = 1/R₁ + 1/R₂.',
      grade: 'Grade 10–12',
    },
    {
      title: 'Coulomb’s Law & Capacitance',
      formula: 'F = k|q₁q₂| / r²   |   Q = CV   |   U = ½CV²',
      note: 'k = 8.99 × 10⁹ N·m²/C².',
      grade: 'Grade 12',
    },
    {
      title: 'Photoelectric Effect & Photon Energy',
      formula: 'E = hf = hc / λ   |   KEmax = hf − Φ',
      note: 'Planck’s constant h = 6.63 × 10⁻³⁴ J·s.',
      grade: 'Grade 12',
    },
  ],
  chemistry: [
    {
      title: 'Moles, Mass & Avogadro’s Number',
      formula: 'n = m / M   |   N = n × Nₐ',
      note: 'n = moles, m = mass (g), M = molar mass (g/mol), Nₐ = 6.022 × 10²³ mol⁻¹.',
      grade: 'Grade 9–10',
    },
    {
      title: 'Molarity & Dilution',
      formula: 'M = n / V(L)   |   M₁V₁ = M₂V₂',
      note: 'Always convert solution volume to liters when computing molarity M.',
      grade: 'Grade 10–12',
    },
    {
      title: 'Ideal Gas Law',
      formula: 'PV = nRT   |   (P₁V₁)/T₁ = (P₂V₂)/T₂',
      note: 'T must be in Kelvin (K = °C + 273.15). R = 0.0821 L·atm/(mol·K).',
      grade: 'Grade 11',
    },
    {
      title: 'pH, pOH & Water Ion Product',
      formula: 'pH = −log[H⁺]   |   pH + pOH = 14   |   Kw = [H⁺][OH⁻] = 1.0 × 10⁻¹⁴',
      note: 'Valid at 25 °C (298 K). Strong acids dissociate completely.',
      grade: 'Grade 12',
    },
    {
      title: 'Reaction Enthalpy & Gibbs Free Energy',
      formula: 'ΔG = ΔH − TΔS   |   ΔHrxn = ΣΔHf(products) − ΣΔHf(reactants)',
      note: 'Spontaneous process when ΔG < 0.',
      grade: 'Grade 11–12',
    },
    {
      title: 'Faraday’s First Law of Electrolysis',
      formula: 'm = (M × I × t) / (n × F)',
      note: 'F = 96,485 C/mol (Faraday constant), I = current (A), t = time (s).',
      grade: 'Grade 12',
    },
    {
      title: 'Equilibrium Constant (Kc & Kp)',
      formula: 'Kc = [C]ᶜ[D]ᵈ / ([A]ᵃ[B]ᵇ)   |   Kp = Kc(RT)^Δn',
      note: 'For aA + bB ⇌ cC + dD; Δn = (moles gas products) − (moles gas reactants).',
      grade: 'Grade 11–12',
    },
  ],
};
