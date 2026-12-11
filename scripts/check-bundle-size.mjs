#!/usr/bin/env node
// Fail the build when the JavaScript a cold start has to load grows past its
// budget.
//
// Run manually:  npm run build && npm run check:bundle-size
// Run in CI:     after the build gate.
//
// Why this exists. Every launch downloads, parses and runs the startup chunks
// before the first screen can render, and on a low-end Android WebView that is
// most of the cold start. v1.17 (limecore#13, #18) cut them by moving the
// languages and every screen a launch does not open on into their own chunks.
// Nothing stops a later change from undoing that with one static import of a
// lazy screen or a heavy library, and the build gives no sign when it happens.
//
// What is measured. The scripts `dist/index.html` loads before anything else:
// its module entry and the chunks Vite modulepreloads for it, as on-disk bytes
// (the limecore#13 method, so the numbers match the release notes). Lazy
// chunks are not counted; they load when used.
//
// The budget only goes down. When a change shrinks startup, lower it in the
// same PR. Raising it is a decision to make on purpose, in a PR that says why.
import { readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Raised once, on purpose (owner decision 2026-10-08, limecore#21): React 19's
// client renderer is 78.6 KiB larger than 18's, and no app change avoids it.
// Measured one package at a time on the same commit: react-router 7 +15.5,
// React 19 +78.6, zustand 5 -3.0 KiB. 590 -> 655 covers that and nothing else;
// from here the budget only goes down again.
//
// Raised again (2026-10-12, LimeLog#70, under the owner's v1.18.1 cloud-build
// rules on limecore#57: "raise slightly in the first PR that needs it, with a
// note"). Two held v1.18.1 PRs add startup code: PR #67 (offline start,
// reminders; +2.0 KiB, raises this to 658 on its own branch) and this
// training PR (Today's resume card, the phase rules, PR retraction, the
// localized strings that are always bundled; +3.6 KiB). Together about
// 658.8 KiB; 661 covers both and nothing else. LimeLog#70 stays open for the
// lazy-load pass that should bring it back down. When the two PRs meet in a
// rebase, keep the higher value.
//
// 2026-10-19, v1.18.1 integration (CTO): with the training PR and the whole
// sign-out / takeover stack (#81-#96) merged together, startup JS measured
// 661.6 KiB, 0.6 over the 661 estimate. 662 covers the measured total and
// nothing else. LimeLog#70 (lazy-load pass) stays open to bring it back down.
// v1.21 (LimeLog#116): the built-in exercise seed, the notifications module,
// captcha and the policy note left the startup chunk, 652.7 -> 634.7 KiB. Set
// at the measured size so the headroom is not spent by default.
// v1.22 (limecore#126): English, the fallback language, is a chunk like the
// other nine (src/i18n/index.ts), 633.3 -> 611.2 KiB. Strings added to
// en.json no longer count against this budget.
// 20 KiB of headroom is kept above the measured size on the owner's decision
// (2026-11-19, limecore#126), for the v1.22 fixes that touch the first screen.
// The release PR sets it back to the measured size.
const BUDGET_KIB = 625.3; // 2026-12-11 (v1.24 polish, owner-approved 2026-12-11 (E3–E6: route preload map + Today strip), limecore registry): develop 639963 B → 640247 B with E3–E6, +284 B: ~189 B is the startup chunk's preload map (Progress, Body and Program now load more lazy kit chunks), ~95 B the Today strip and exports. Set to that plus ~137 B headroom (640384 B); was 625.1 (2026-12-11 (v1.24 polish kit, owner-approved 2026-12-11, limecore registry): up to +2 KiB allowed for the shared page header and the B4 confirm dialog only. Before: develop 639863 B (624.9 KiB); the kit with the dialog at startup measured 640955 B. After moving the dialog's view to load on first open: 639970 B (625.0 KiB). Set to that plus the ~137 B headroom develop had (640102 B), a rise of 102 B; was 625 (2026-12-07 (v1.24, limelog#216 + #221): 624.6 measured (639603 B) with react-router 7.18.7 (+0.4 KiB) and only `version` read from package.json (-1.6 KiB, it was bundled whole); 625 not 624.7 because limelog#197 (PR #219) adds 0.2 KiB of startup and lands separately; was 626 (2026-12-02, v1.22.0 release): 625.0 measured (640003 B), set to the measured total rounded up; was 632 (2026-11-19, limecore#126): 611.2 measured with en.json on demand, plus 20 KiB of v1.22 headroom (owner decision); was 634 (2026-11-16, limecore#101): 632.9 measured with the Nexus inherit on demand, set at 634 not 633 because the other v1.21.1 PRs (delete account, export file, opt-in consent) add about 0.2-0.4 KiB of startup between them; the release PR sets it to the measured total; was 635 (2026-11-06, LimeLog#116): 634.7 measured; was 653 (2026-11-05, limecore#73): 652.7 measured with the sign-in screen on demand; was 660 (2026-10-30, LimeLog#110: 659.4 with the workout pull on demand), 662, 661 (2026-10-12), 655 (2026-10-08, limecore#21: 653.2 KiB measured)

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

let html;
try {
  html = readFileSync(join(DIST, 'index.html'), 'utf8');
} catch {
  console.error('check:bundle-size: dist/index.html not found. Run `npm run build` first.');
  process.exit(1);
}

const tags = html.match(/<(script|link)\b[^>]*>/g) ?? [];
const files = [];
for (const tag of tags) {
  const isEntry = /^<script\b/.test(tag) && /type="module"/.test(tag);
  const isPreload = /^<link\b/.test(tag) && /rel="modulepreload"/.test(tag);
  if (!isEntry && !isPreload) continue;
  const ref = (tag.match(/\b(?:src|href)="([^"]+)"/) ?? [])[1];
  if (!ref || /^[a-z]+:/i.test(ref)) continue;
  files.push(ref.replace(/^\.?\//, ''));
}

if (files.length === 0) {
  console.error('check:bundle-size: no module scripts found in dist/index.html.');
  process.exit(1);
}

let total = 0;
for (const f of files) {
  const bytes = statSync(join(DIST, f)).size;
  total += bytes;
  console.log(`  ${f}  ${bytes} B`);
}
const kib = total / 1024;
const line = `startup JS ${total} B = ${kib.toFixed(1)} KiB, budget ${BUDGET_KIB} KiB`;
if (kib > BUDGET_KIB) {
  console.error(`check:bundle-size FAILED: ${line}.`);
  console.error('Something that used to load on demand is now in a startup chunk. Look for a new');
  console.error('static import of a lazy screen, view or language, or a heavy library imported');
  console.error('from code that runs at startup.');
  process.exit(1);
}
console.log(`check:bundle-size passed: ${line}.`);
