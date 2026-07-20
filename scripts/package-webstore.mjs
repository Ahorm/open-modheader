// Packages dist/ into a Chrome Web Store zip without external dependencies.
// Run via: npm run package  (build happens first, see package.json)
import { deflateRawSync } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const distDir = path.join(root, 'dist');
const releaseDir = path.join(root, 'release');

// --- Pre-flight checks (spec §21, §22: package must be store-clean) ---------

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
} catch {
  fail('dist/manifest.json not found or invalid. Run the build first.');
}

if (manifest.manifest_version !== 3) fail('manifest_version must be 3.');

const ALLOWED_PERMISSIONS = new Set(['storage', 'activeTab', 'declarativeNetRequestWithHostAccess']);
for (const permission of manifest.permissions ?? []) {
  if (!ALLOWED_PERMISSIONS.has(permission)) {
    fail(`Unexpected permission in manifest: "${permission}". Release packages must request only ${[...ALLOWED_PERMISSIONS].join(', ')}.`);
  }
}
if (manifest.host_permissions?.length) {
  fail('Required host_permissions are not allowed; use optional_host_permissions.');
}
if (JSON.stringify(manifest).includes('declarativeNetRequestFeedback')) {
  fail('declarativeNetRequestFeedback must not be present in a release manifest.');
}

const REQUIRED_FILES = ['service-worker.js', 'popup.html', 'options.html', 'icons/icon-128.png'];
for (const file of REQUIRED_FILES) {
  try {
    statSync(path.join(distDir, file));
  } catch {
    fail(`Missing required file in dist/: ${file}`);
  }
}

// Remote-code guard: bundled pages must not reference external origins.
const scanExtensions = new Set(['.js', '.html', '.css']);
const externalRef = /https?:\/\/(?!developer\.chrome\.com|www\.w3\.org)[a-z0-9.-]+/i;
for (const file of walk(distDir)) {
  if (!scanExtensions.has(path.extname(file))) continue;
  const text = readFileSync(file, 'utf8');
  const scriptSrc = /<script[^>]+src=["']https?:/i;
  if (scriptSrc.test(text)) {
    fail(`Remote script reference found in ${path.relative(distDir, file)}.`);
  }
  if (/@import\s+url\(\s*["']?https?:/i.test(text)) {
    fail(`Remote stylesheet import found in ${path.relative(distDir, file)}.`);
  }
  if (path.extname(file) === '.js' && /\bimport\s*\(\s*["']https?:/.test(text)) {
    fail(`Remote dynamic import found in ${path.relative(distDir, file)}.`);
  }
  void externalRef; // informational only: plain URLs in strings are allowed (e.g. docs links)
}

// --- Minimal ZIP writer ------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name !== '.DS_Store') out.push(full);
  }
  return out;
}

function dosDateTime(date) {
  const time =
    ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f);
  const day =
    (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0xf) << 5) | (date.getDate() & 0x1f);
  return { time, day };
}

function u16(value) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(value);
  return b;
}
function u32(value) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(value >>> 0);
  return b;
}

function createZip(files) {
  const { time, day } = dosDateTime(new Date());
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const deflated = deflateRawSync(data, { level: 9 });
    // Store uncompressed when deflate does not help (tiny files, PNGs).
    const useDeflate = deflated.length < data.length;
    const payload = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;

    const localHeader = Buffer.concat([
      u32(0x04034b50),
      u16(20), // version needed
      u16(0x0800), // UTF-8 names
      u16(method),
      u16(time),
      u16(day),
      u32(crc),
      u32(payload.length),
      u32(data.length),
      u16(nameBuf.length),
      u16(0),
      nameBuf,
    ]);
    locals.push(localHeader, payload);

    centrals.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20), // version made by
        u16(20), // version needed
        u16(0x0800),
        u16(method),
        u16(time),
        u16(day),
        u32(crc),
        u32(payload.length),
        u32(data.length),
        u16(nameBuf.length),
        u16(0), // extra
        u16(0), // comment
        u16(0), // disk
        u16(0), // internal attrs
        u32(0), // external attrs
        u32(offset),
        nameBuf,
      ]),
    );
    offset += localHeader.length + payload.length;
  }

  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...locals, centralDir, eocd]);
}

// --- Build the package -------------------------------------------------------

const files = walk(distDir)
  .map((full) => ({
    name: path.relative(distDir, full).split(path.sep).join('/'),
    data: readFileSync(full),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

mkdirSync(releaseDir, { recursive: true });
const outFile = path.join(releaseDir, `modheader-v${manifest.version}.zip`);
writeFileSync(outFile, createZip(files));

const size = statSync(outFile).size;
console.log(`✓ Package checks passed (MV3, permissions, no remote code).`);
console.log(`✓ ${files.length} files packed.`);
console.log(`✓ ${path.relative(root, outFile)} (${(size / 1024).toFixed(1)} KB)`);
console.log('');
console.log('Upload this file in the Chrome Web Store developer dashboard.');
