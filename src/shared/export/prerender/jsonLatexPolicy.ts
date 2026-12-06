/**
 * Which JSON property values may receive pre-rendered formulas.
 *
 * Dependency-free so the print runtime can share it with the server pre-renderer without
 * bundling MathJax.
 */

/**
 * JSON keys whose values are compared/used verbatim at runtime, or rendered in a context that
 * cannot show an SVG (access codes, identifiers, button labels placed in an <input value="">).
 * These must never be turned into pre-rendered <span> markup -- even if they contain LaTeX-like
 * delimiters. Otherwise the substituted SVG would change the literal (e.g. adaptative-quiz
 * enterCodeAccess() matches itinerary.codeAccess), appear as raw markup (scrambled-list
 * buttonText), or corrupt an <option value=""> while breaking the value/answer comparison (form
 * dropdown wrongAnswersValue).
 *
 * Mirrors NON_RENDERABLE_JSON_KEYS in public/app/common/LatexPreRenderer.js.
 */
export const NON_RENDERABLE_JSON_KEYS: ReadonlySet<string> = new Set(['codeAccess', 'buttonText', 'wrongAnswersValue']);
