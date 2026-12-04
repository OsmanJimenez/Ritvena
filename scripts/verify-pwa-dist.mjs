import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const distDir = resolve(process.cwd(), 'dist/ritvena/browser');
const expectedBase = process.argv[2] || '/Ritvena/';

function fail(msg) {
  console.error(`PWA DIST CHECK FAILED: ${msg}`);
  process.exit(1);
}

const indexPath = resolve(distDir, 'index.html');
if (!existsSync(indexPath)) fail('dist/ritvena/browser/index.html missing');
const html = readFileSync(indexPath, 'utf8');

// 1. Verify exactly one manifest link and correct base href
const manifestLinks = html.match(/<link\b[^>]*\brel=["'][^"']*\bmanifest\b[^"']*["'][^>]*>/gi) ?? [];
if (manifestLinks.length !== 1) {
  fail(`Expected exactly 1 manifest <link> in dist index.html, found ${manifestLinks.length}`);
}
if (!html.includes(`<base href="${expectedBase}"`)) {
  fail(`Expected <base href="${expectedBase}"> in dist index.html`);
}
if (!html.includes('src="pwa-capture.js"')) {
  fail('Missing <script src="pwa-capture.js"> in dist index.html');
}

// 2. Verify manifest.webmanifest JSON, identity, scope, start_url, and PNG icons
const manifestPath = resolve(distDir, 'manifest.webmanifest');
if (!existsSync(manifestPath)) fail('manifest.webmanifest missing in dist');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

if (manifest.id !== expectedBase || manifest.scope !== expectedBase || manifest.start_url !== expectedBase) {
  fail(
    `Manifest id/scope/start_url mismatch for ${expectedBase}: id=${manifest.id}, scope=${manifest.scope}, start_url=${manifest.start_url}`,
  );
}

for (const icon of manifest.icons ?? []) {
  if (icon.type !== 'image/png') {
    fail(`Non-PNG icon in manifest.webmanifest: ${icon.src} (${icon.type})`);
  }
  const iconPath = resolve(distDir, icon.src);
  if (!existsSync(iconPath)) fail(`Manifest icon missing in dist: ${icon.src}`);
  const buf = readFileSync(iconPath);
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    fail(`Icon ${icon.src} is not a valid PNG`);
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (`${w}x${h}` !== icon.sizes) {
    fail(`Icon ${icon.src} dimensions ${w}x${h} do not match declared ${icon.sizes}`);
  }
}

// 3. Verify Service Worker files & SHA-1 hashTable integrity
const ngswPath = resolve(distDir, 'ngsw.json');
const workerPath = resolve(distDir, 'ngsw-worker.js');
if (!existsSync(ngswPath) || !existsSync(workerPath)) {
  fail('ngsw.json or ngsw-worker.js missing in dist');
}

const ngsw = JSON.parse(readFileSync(ngswPath, 'utf8'));
let checkedCount = 0;
for (const [urlPath, expectedHash] of Object.entries(ngsw.hashTable ?? {})) {
  const rel = urlPath.startsWith(expectedBase)
    ? urlPath.slice(expectedBase.length)
    : urlPath.replace(/^\//, '');
  const filePath = resolve(distDir, rel);
  if (!existsSync(filePath)) {
    fail(`ngsw.json references missing file: ${urlPath} -> ${filePath}`);
  }
  const actualHash = createHash('sha1').update(readFileSync(filePath)).digest('hex');
  if (actualHash !== expectedHash) {
    fail(`ngsw.json SHA-1 mismatch for ${urlPath}: expected ${expectedHash}, got ${actualHash}`);
  }
  checkedCount++;
}

console.log(
  `PWA DIST CHECK PASSED: base=${expectedBase}, 1 manifest link, ${manifest.icons.length} PNG icons verified, ${checkedCount} ngsw.json SHA-1 hashes verified.`,
);
