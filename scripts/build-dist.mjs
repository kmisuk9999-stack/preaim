// PREAIM — static bundle builder (zero dependencies).
// Copies the runtime files of the prototype into a deploy folder (default: ../dist)
// and checks that the bundle has no external references.
//
//   node scripts/build-dist.mjs [outDir]

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = resolve(root, process.argv[2] || '../dist');

const RUNTIME = ['index.html', 'display.html', 'src', 'LICENSE', 'README.md'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const item of RUNTIME) {
  const src = join(root, item);
  if (!existsSync(src)) { console.error(`missing ${item}`); process.exit(1); }
  cpSync(src, join(out, item), { recursive: true });
}

writeFileSync(join(out, '_headers'), [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  '  Cache-Control: public, max-age=0, must-revalidate',
  '/src/*',
  '  Cache-Control: public, max-age=3600',
  '',
].join('\n'));
writeFileSync(join(out, '.nojekyll'), '');
writeFileSync(join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p));
    else files.push(p);
  }
  return files;
}

const files = walk(out).sort();
const external = [];
let bytes = 0;
for (const f of files) {
  const rel = relative(out, f);
  const size = statSync(f).size;
  bytes += size;
  if (!/\.(html|js|css)$/.test(f)) continue;
  const text = readFileSync(f, 'utf8');
  // strip comments so licence/attribution text does not count
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const m = (code.match(/https?:\/\/[^\s'"`)<>]+/g) || []).filter((u) => !u.startsWith('http://www.w3.org/'));
  if (m.length) external.push({ file: rel, urls: m });
}
const moduleRefs = [];
for (const f of files.filter((x) => x.endsWith('.html'))) {
  const html = readFileSync(f, 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)) {
    if (m[1].startsWith('data:')) continue;
    const target = join(dirname(f), m[1]);
    if (!existsSync(target)) moduleRefs.push({ file: relative(out, f), ref: m[1] });
  }
}

const report = {
  out,
  files: files.map((f) => ({ path: relative(out, f), bytes: statSync(f).size })),
  totalBytes: bytes,
  externalUrls: external,
  brokenLocalRefs: moduleRefs,
  ok: external.length === 0 && moduleRefs.length === 0,
};
writeFileSync(join(out, '..', 'dist-verify.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ out, fileCount: files.length, totalBytes: bytes, externalUrls: external.length, brokenLocalRefs: moduleRefs.length, ok: report.ok }));
process.exit(report.ok ? 0 : 1);
