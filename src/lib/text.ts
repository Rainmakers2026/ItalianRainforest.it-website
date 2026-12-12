/** Acronyms that stay in capitals when a type name is written in sentence case. */
const ACRONYMS = new Set(['VC', 'RDFIS']);
/**
 * Sentence case for the names of the player types ("Venture builders / startup studios",
 * "VC funds"): lower case except the first letter; acronyms stay in capitals.
 */
export function sentenceCase(text: string): string {
  const lower = text
    .split(/(\s+)/)
    .map((w) => (ACRONYMS.has(w.toUpperCase()) ? w.toUpperCase() : w.toLowerCase()))
    .join('');
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}
