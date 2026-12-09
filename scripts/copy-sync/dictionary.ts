/**
 * Path-aware reader / writer of the dictionary sources (src/lib/i18n/dictionaries/{it,en}.ts).
 *
 * The same text appears many times in a dictionary ("Mappa", "Infografica", "{n} player"), so a change is never
 * located by searching its text: the object literal is parsed and every string literal is indexed by its key path
 * (`hero.lead`, `faq.items.3.a`). A change is written only at its own path, only if the current literal there still
 * equals the value the change was computed from, and the result is re-parsed and verified before anything is saved.
 */

export interface Literal {
  start: number;
  end: number;
  value: string;
}

type Tok =
  { t: 'str'; start: number; end: number; value: string } | { t: 'p'; v: string; start: number } | { t: 'w'; v: string; start: number };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '/' && src[i + 1] === '/') {
      const n = src.indexOf('\n', i);
      i = n < 0 ? src.length : n;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const n = src.indexOf('*/', i + 2);
      i = n < 0 ? src.length : n + 2;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const start = i;
      let value = '';
      let template = false;
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') {
          const n = src[i + 1];
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', b: '\b', f: '\f', v: '\v' };
          if (n === 'u') {
            const m = /^u\{([0-9a-fA-F]+)\}|^u([0-9a-fA-F]{4})/.exec(src.slice(i + 1));
            if (m) {
              value += String.fromCodePoint(parseInt(m[1] ?? m[2] ?? '0', 16));
              i += 1 + m[0].length;
              continue;
            }
          }
          if (n === '\r' && src[i + 2] === '\n') {
            i += 3;
            continue;
          }
          if (n === '\n') {
            i += 2;
            continue;
          }
          value += (n !== undefined ? map[n] : undefined) ?? n ?? '';
          i += 2;
          continue;
        }
        if (c === '`' && src[i] === '$' && src[i + 1] === '{') template = true;
        value += src[i++];
      }
      i++;
      out.push(template ? { t: 'w', v: '`template`', start } : { t: 'str', start, end: i, value });
      continue;
    }
    if ('{}[]:,=();'.includes(c)) {
      out.push({ t: 'p', v: c, start: i });
      i++;
      continue;
    }
    const m = /^[^\s{}[\]:,=();'"`/]+/.exec(src.slice(i));
    const w: string = m ? m[0] : c;
    out.push({ t: 'w', v: w, start: i });
    i += w.length;
  }
  return out;
}

/** Index of every string literal of the dictionary object (`const it = {…}` / `const en: Dictionary = {…}`) by key path. */
export function indexDictionary(src: string): Map<string, Literal> {
  const toks = tokenize(src);
  let k = toks.findIndex(
    (t, i) => t.t === 'w' && t.v === 'const' && toks[i + 1]?.t === 'w' && /^(it|en)$/.test((toks[i + 1] as { v: string }).v),
  );
  if (k < 0) throw new Error('dizionario: dichiarazione "const it|en" non trovata');
  while (k < toks.length && !(toks[k]?.t === 'p' && (toks[k] as { v: string }).v === '=')) k++;
  k++;
  const out = new Map<string, Literal>();
  const peek = () => toks[k];
  const isP = (v: string) => peek()?.t === 'p' && (peek() as { v: string }).v === v;
  const expect = (v: string) => {
    if (!isP(v)) throw new Error(`dizionario: atteso "${v}" in posizione ${peek()?.start ?? 'fine'}`);
    k++;
  };
  const skipOther = () => {
    // a non-string, non-container value (number, boolean, identifier, call): skipped up to the next separator
    let depth = 0;
    while (k < toks.length) {
      const t = peek();
      if (!t) return;
      if (t.t === 'p') {
        const v = (t as { v: string }).v;
        if ('([{'.includes(v)) depth++;
        else if (')]}'.includes(v)) {
          if (depth === 0) return;
          depth--;
        } else if (v === ',' && depth === 0) return;
      }
      k++;
    }
  };
  const value = (path: string[]) => {
    const t = peek();
    if (!t) throw new Error('dizionario: fine inattesa');
    if (t.t === 'str') {
      out.set(path.join('.'), { start: t.start, end: t.end, value: t.value });
      k++;
      // `'a' + 'b'` or `'x' as const`: not a plain literal — removed from the index (never written)
      if (!(isP(',') || isP('}') || isP(']'))) {
        out.delete(path.join('.'));
        skipOther();
      }
    } else if (isP('{') || isP('[')) {
      if (isP('{')) object(path);
      else array(path);
      if (!(isP(',') || isP('}') || isP(']'))) skipOther(); // `[] as string[]`
    } else skipOther();
  };
  const object = (path: string[]) => {
    expect('{');
    while (!isP('}')) {
      const t = peek();
      if (!t) throw new Error('dizionario: oggetto non chiuso');
      let key: string;
      if (t.t === 'str') key = t.value;
      else if (t.t === 'w' && /^[A-Za-z_$][\w$]*$/.test(t.v)) key = t.v;
      else throw new Error(`dizionario: chiave non supportata in posizione ${t.start}`);
      k++;
      expect(':');
      value([...path, key]);
      if (isP(',')) k++;
    }
    expect('}');
  };
  const array = (path: string[]) => {
    expect('[');
    let n = 0;
    while (!isP(']')) {
      value([...path, String(n++)]);
      if (isP(',')) k++;
    }
    expect(']');
  };
  object([]);
  return out;
}

/** Same quoting style as the dictionaries: single quotes, typographic apostrophes untouched. */
export function encode(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n')}'`;
}

export interface Edit {
  path: string;
  expected: string;
  value: string;
}

/**
 * Applies edits at their key paths. Throws (nothing returned, nothing written by the caller) when a path is missing,
 * its current value differs from `expected`, or the re-parsed result differs anywhere else.
 */
export function editDictionary(src: string, edits: Edit[]): string {
  const before = indexDictionary(src);
  const located = edits.map((e) => {
    const lit = before.get(e.path);
    if (!lit) throw new Error(`chiave ${e.path} non trovata`);
    if (lit.value !== e.expected) throw new Error(`chiave ${e.path}: il testo attuale è cambiato`);
    return { e, lit };
  });
  let out = src;
  for (const { e, lit } of [...located].sort((a, b) => b.lit.start - a.lit.start))
    out = out.slice(0, lit.start) + encode(e.value) + out.slice(lit.end);
  const after = indexDictionary(out);
  const changed = new Map(edits.map((e) => [e.path, e.value]));
  if (after.size !== before.size) throw new Error('verifica fallita: numero di chiavi cambiato');
  for (const [p, lit] of before) {
    const now = after.get(p);
    if (!now) throw new Error(`verifica fallita: chiave ${p} scomparsa`);
    const want = changed.has(p) ? changed.get(p)! : lit.value;
    if (now.value !== want) throw new Error(`verifica fallita: chiave ${p}`);
  }
  return out;
}
