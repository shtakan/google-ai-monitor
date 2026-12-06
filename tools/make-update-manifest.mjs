#!/usr/bin/env node
/**
 * Builds the static Tauri updater manifest (latest.json) and SHA256SUMS.txt.
 *
 * Contract: docs/UPDATER.md. The manifest is attached to the GitHub Release
 * together with the MSI, its .sig and SHA256SUMS.txt. The endpoint stays
 * HTTPS-only; rollout/disabled are client-side gates, not security controls.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) throw new Error(`unexpected argument: ${token}`);
    const key = token.slice(2);
    if (key === 'disabled') {
      result.disabled = true;
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`missing value for --${key}`);
    result[key] = value;
    index += 1;
  }
  return result;
}

export function buildManifest({
  version,
  msiName,
  signature,
  notes = '',
  repo,
  tag,
  rollout = 100,
  channel = 'stable',
  disabled = false,
  sha256: digest,
  size = 0,
  pubDate = new Date().toISOString(),
  downloadUrl,
}) {
  if (!SEMVER.test(version)) throw new Error(`version is not SemVer: ${version}`);
  if (!msiName || !/\.msi$/i.test(msiName)) throw new Error('MSI file name is required');
  if (!signature || signature.trim().length < 40) {
    throw new Error('minisign .sig is missing or too short');
  }
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`repo is invalid: ${repo}`);
  if (!tag || !/^[\w./-]+$/.test(tag)) throw new Error(`tag is invalid: ${tag}`);
  if (!Number.isInteger(rollout) || rollout < 0 || rollout > 100) {
    throw new Error('rollout must be an integer 0..100');
  }
  if (!['stable', 'beta'].includes(channel)) throw new Error(`channel is invalid: ${channel}`);
  if (!digest || !/^[0-9a-f]{64}$/.test(digest)) throw new Error('sha256 must be 64 lowercase hex');

  const clean = signature.replace(/\r/g, '').trim();
  const url = downloadUrl
    || `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(msiName)}`;
  if (downloadUrl && !/^https?:\/\//.test(downloadUrl)) {
    throw new Error('downloadUrl must be an http(s) URL');
  }
  const manifest = {
    version,
    notes: notes.trim(),
    pub_date: pubDate,
    channel,
    rollout,
    platforms: {
      'windows-x86_64': {
        signature: clean,
        url,
        sha256: digest,
        size,
      },
    },
  };
  if (disabled) manifest.disabled = true;
  return manifest;
}

export function checksumLine(digest, fileName) {
  return `${digest}  ${fileName}\n`;
}

function changelogNotes(version) {
  const text = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = text.match(new RegExp(`## \\[${escaped}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`));
  if (!match) return `Google-AI-Monitor ${version}. См. CHANGELOG.md.`;
  return match[1].replace(/^\s*\n/, '').trim();
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const version = args.version || config.version;
  const msi = args.msi
    ? resolve(ROOT, args.msi)
    : resolve(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'msi');
  const msiPath = msi.endsWith('.msi')
    ? msi
    : join(msi, `${config.productName}_${version}_x64_en-US.msi`);
  if (!existsSync(msiPath)) throw new Error(`MSI not found: ${msiPath}`);
  const sigPath = `${msiPath}.sig`;
  if (!existsSync(sigPath)) throw new Error(`signature not found: ${sigPath}`);

  const bytes = readFileSync(msiPath);
  const digest = sha256(bytes);
  const signature = readFileSync(sigPath, 'utf8');
  const notes = args['notes-file']
    ? readFileSync(resolve(ROOT, args['notes-file']), 'utf8')
    : changelogNotes(version);
  const rollout = args.rollout === undefined ? 100 : Number.parseInt(args.rollout, 10);
  const channel = args.channel || 'stable';
  const repo = args.repo || 'shtakan/google-ai-monitor';
  const tag = args.tag || `v${version}`;
  const out = resolve(ROOT, args.out || 'latest.json');
  const sums = resolve(ROOT, args.sums || 'SHA256SUMS.txt');

  const manifest = buildManifest({
    version,
    msiName: basename(msiPath),
    signature,
    notes,
    repo,
    tag,
    rollout,
    channel,
    disabled: args.disabled === true,
    sha256: digest,
    size: bytes.length,
    downloadUrl: args.url,
  });

  writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  writeFileSync(sums, checksumLine(digest, basename(msiPath)), 'utf8');
  if (args['notes-out']) {
    writeFileSync(resolve(ROOT, args['notes-out']), `${notes.trim()}\n`, 'utf8');
  }
  console.log(JSON.stringify({
    out,
    sums,
    version,
    channel,
    rollout,
    disabled: Boolean(manifest.disabled),
    msi: basename(msiPath),
    size: bytes.length,
    sha256: digest,
  }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`make-update-manifest: ${error.message}`);
    process.exit(1);
  }
}
