import strict from 'node:assert/strict';

// Several contract tests read source files as text and match patterns against them. Prettier owns the layout of those
// files (spaces, line breaks, trailing commas), so a pattern must not depend on it. tolerant() widens a pattern only at
// the places Prettier is free to change; the tokens themselves must still be present, in the same order.
//
//   `foo(a,b)`  ->  matches  `foo(a, b)`  and  `foo(\n  a,\n  b,\n)`
//
// Widening is additive: anything the original pattern matched, the tolerant one matches too.
export function tolerant(re) {
  const s = re.source;
  let out = '';
  let inClass = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const n = s[i + 1];
    if (c === '\\') {
      if (!inClass && n === '|' && s[i + 2] === '\\' && s[i + 3] === '|') {
        out += '\\s*\\|\\|\\s*'; // the `||` operator
        i += 3;
        continue;
      }
      i++;
      if (inClass) {
        out += c + n;
      } else if (n === '(' || n === '{' || n === '[') {
        // `async (x) =>`, `try {`: Prettier puts a space before the opener
        out += `${n === '[' ? '' : '\\s*'}\\${n}\\s*`;
      } else if (n === ')' || n === '}' || n === ']') {
        out += `\\s*,?\\s*\\${n}\\s*`; // trailing space: `} catch`
      } else if (n === '?' || n === '+') {
        out += `\\s*\\${n}\\s*`;
      } else {
        out += c + n;
      }
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      continue;
    }
    if (c === '[') {
      inClass = true;
      out += c;
      continue;
    }
    if (c === '(' && n === '?') {
      // group prefix: (?: (?= (?! (?<name> (?<= (?<!  -- copied untouched
      const m = /^\(\?(?:<[=!]|<[A-Za-z_]\w*>|[:=!])/.exec(s.slice(i));
      const prefix = m ? m[0] : '(?';
      out += prefix;
      i += prefix.length - 1;
      continue;
    }
    if (c === '{') {
      const q = /^\{\d*,?\d*\}/.exec(s.slice(i));
      if (q) {
        out += q[0];
        i += q[0].length - 1;
        continue;
      }
    }
    if (c === ' ') {
      out += '\\s+'; // a space between words in the pattern may be a space or a line break
      continue;
    }
    if (c === ',') {
      out += ',\\s*';
      continue;
    }
    if (c === ':') {
      out += '\\s*:\\s*'; // object keys and type annotations (`a: b`), and the ternary colon (`x ? 1 : 0`)
      continue;
    }
    if (c === '&' && n === '&') {
      out += '\\s*&&\\s*';
      i++;
      continue;
    }
    const op = /^(?:!=+|=+>?|[<>]=)/.exec(s.slice(i)); // === !== == = => <= >=  (a lone `!`, `<` or `>` is left alone)
    if (op) {
      out += `\\s*${op[0]}\\s*`;
      i += op[0].length - 1;
      continue;
    }
    out += c;
  }
  return new RegExp(out, re.flags);
}

// Plain-text version of the same idea, for `source.includes('literal')` style checks.
export const contains = (source, literal) =>
  tolerant(new RegExp(literal.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'))).test(source);

const widen = (fn) => (actual, expected, message) =>
  fn(actual, expected instanceof RegExp ? tolerant(expected) : expected, message);

const assert = Object.assign((...args) => strict(...args), strict, {
  match: widen(strict.match),
  doesNotMatch: widen(strict.doesNotMatch),
});

export default assert;
