/**
 * Shared SQL normalisation for comparing migration text.
 *
 * Lives in its own module because both the ledger-equivalence test and the extension-schema
 * guard need it, and importing one test file from another runs the importer's top-level code
 * — including its `process.exit`. That was a real bug: the guard silently exited 0 after
 * printing the *other* suite's output. Shared code belongs in a module, not a test.
 */

/** Strip `--` line comments and block comments, respecting quoted strings. */
export function stripComments(sql) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLine = false;
  let inBlock = false;
  while (i < sql.length) {
    const c = sql[i];
    const n = sql[i + 1];
    if (inLine) {
      if (c === '\n') {
        inLine = false;
        out += '\n';
      }
      i++;
      continue;
    }
    if (inBlock) {
      if (c === '*' && n === '/') {
        inBlock = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (inSingle) {
      out += c;
      if (c === "'") {
        if (n === "'") {
          out += n;
          i += 2;
          continue;
        }
        inSingle = false;
      }
      i++;
      continue;
    }
    if (inDouble) {
      out += c;
      if (c === '"') inDouble = false;
      i++;
      continue;
    }
    if (c === "'") {
      inSingle = true;
      out += c;
      i++;
      continue;
    }
    if (c === '"') {
      inDouble = true;
      out += c;
      i++;
      continue;
    }
    if (c === '-' && n === '-') {
      inLine = true;
      i += 2;
      continue;
    }
    if (c === '/' && n === '*') {
      inBlock = true;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Normalise to comparable executable SQL: drop comments, collapse whitespace, remove the
 * transaction wrapper the CLI strips when storing statements, drop trailing semicolons.
 */
export function normalise(sql) {
  let s = stripComments(sql).replace(/\s+/g, ' ').trim();
  s = s.replace(/^begin\s*;/i, '').trim();
  s = s.replace(/commit\s*;?$/i, '').trim();
  s = s.replace(/;\s*$/, '').trim();
  return s;
}
