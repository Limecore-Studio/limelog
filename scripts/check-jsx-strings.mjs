#!/usr/bin/env node
// Fail the build when a .tsx file renders hard-coded English.
//
// Run manually:  npm run check:i18n
// Run in CI:     part of `npm run lint`.
//
// Why this exists. LimeLog#196 (2026-12-06): an rc tested in Finnish on a
// phone still showed English in places, because nothing stopped a new
// component from writing `<button>Save</button>` or `aria-label="Close"`
// instead of `t('...')`. keys.test.ts checks that every t() key exists; this
// checks that user-visible text goes through t() at all.
//
// What is flagged, using the TypeScript parser (no regex over JSX):
//   - JSX text with a run of two or more letters, e.g. `<p>No sets yet</p>`
//   - a string literal written directly as a JSX child, e.g. `{'Save'}`
//   - a string literal in a user-visible attribute: aria-label, title,
//     placeholder, alt, label, aria-description, aria-valuetext
//   - either of the above reached through `a ? 'x' : 'y'`, `a || 'x'`,
//     `a ?? 'x'`, `a && 'x'`, parentheses or a template literal's text, which
//     is how "Analysing…" and the fatigue hints slipped past a first scan
//   - a letter glued to a value, e.g. `{secs}s`
// Text without letters (`·`, `×`, `—`, `%`, digits) is allowed: it reads the
// same in every language. So are the unit symbols in UNIT_SYMBOLS, which the
// app writes the same way in every locale, as the SI and the phone's own
// keyboard do.
//
// Escape hatch, for text that really is the same in every language (a brand
// name, a language's own name, a unit symbol such as "kg"): put
// `i18n-ignore` in a comment on the same line or the line above, with the
// reason. Keep it rare; the review should ask why.
import ts from 'typescript';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

const VISIBLE_ATTRS = new Set([
  'aria-label', 'title', 'placeholder', 'alt', 'label', 'aria-description', 'aria-valuetext',
]);
const UNIT_SYMBOLS = /(?<!\p{L})(kg|lb|cm|in|km|mi|kcal)(?!\p{L})/gu;
const WORDY_RAW = /\p{L}{2,}/u;
const wordy = (text) => WORDY_RAW.test(text.replace(UNIT_SYMBOLS, ''));

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (name.endsWith('.tsx') && !/\.test\.tsx$/.test(name)) out.push(path);
  }
  return out;
}

const problems = [];

for (const file of files(SRC)) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  // A marker on the node's own line or the line above, or on the opening line
  // (or the line above it) of any enclosing JSX element, so one marker can
  // cover a developer-only block.
  const marked = (n) => {
    const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    return /i18n-ignore/.test(lines[line] ?? '') || /i18n-ignore/.test(lines[line - 1] ?? '');
  };
  const ignored = (node) => {
    for (let n = node; n && n !== sf; n = n.parent) {
      if (n === node || ts.isJsxElement(n)) if (marked(n)) return true;
    }
    return false;
  };
  const report = (node, what, value) => {
    if (ignored(node)) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    problems.push(`${relative(ROOT, file)}:${line + 1}  ${what}: ${JSON.stringify(value.trim().slice(0, 60))}`);
  };
  // The literal text an expression can render, following only the shapes
  // that pass a value through unchanged. A literal handed to a function
  // (t('key'), cn('a', 'b')) is not rendered as-is and is not followed.
  const rendered = (n, out = []) => {
    if (!n) return out;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push([n, n.text]);
    else if (ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ');
      out.push([n, parts]);
    } else if (ts.isParenthesizedExpression(n)) rendered(n.expression, out);
    else if (ts.isConditionalExpression(n)) { rendered(n.whenTrue, out); rendered(n.whenFalse, out); }
    else if (ts.isBinaryExpression(n) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(n.operatorToken.kind)) {
      if (n.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) rendered(n.left, out);
      rendered(n.right, out);
    }
    return out;
  };

  // `{secs}s`, `{days}d`: one letter right after a value is an English unit
  // abbreviation, short enough to pass the two-letter rule above.
  const gluedSuffix = (node) => {
    const kids = node.parent && ts.isJsxElement(node.parent) ? node.parent.children : [];
    const prev = kids[kids.indexOf(node) - 1];
    return !!prev && ts.isJsxExpression(prev) && /^\p{L}/u.test(node.text) && !/^(kg|lb|cm|in|km|mi)\b/u.test(node.text);
  };

  const visit = (node) => {
    if (ts.isJsxText(node)) {
      if (wordy(node.text)) report(node, 'JSX text', node.text);
      else if (gluedSuffix(node)) report(node, 'unit glued to a value', node.text);
    } else if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      for (const [n, text] of rendered(node.expression)) if (wordy(text)) report(n, 'JSX string child', text);
    } else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf);
      if (VISIBLE_ATTRS.has(name)) {
        let init = node.initializer;
        if (init && ts.isJsxExpression(init)) init = init.expression;
        for (const [n, text] of rendered(init)) if (wordy(text)) report(n, `${name}=`, text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

if (problems.length) {
  console.error(`Hard-coded user-visible text in JSX (${problems.length}). Use t('...') and add the key to every locale, or mark a true constant with an i18n-ignore comment:\n`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log('check-jsx-strings: no hard-coded JSX text.');
