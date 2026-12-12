#!/usr/bin/env node
/**
 * Promotes an existing release manifest to a new rollout percentage without
 * rebuilding the MSI. Only `rollout`, `disabled` and `pub_date` change; the
 * MSI URL, SHA-256 and minisign signature are preserved, so every rollout
 * wave installs the exact same binary.
 *
 * Usage:
 *   node tools/promote-rollout.mjs --manifest latest.json --rollout 25
 *   node tools/promote-rollout.mjs --manifest latest.json --rollout 100 \
 *     --tag v1.3.13 --sums SHA256SUMS.txt
 *   node tools/promote-rollout.mjs --manifest latest.json --rollout 0 --disabled
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs } from './make-update-manifest.mjs';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * Возвращает новый манифест с изменёнными rollout/disabled/pub_date.
 * Платформа (url, sha256, signature, size) переносится без изменений.
 */
export function promoteManifest(manifest, options = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('manifest must be an object');
  }
  const version = String(manifest.version || '');
  if (!SEMVER.test(version)) throw new Error(`version is not SemVer: ${version}`);

  const channel = manifest.channel || 'stable';
  if (!['stable', 'beta'].includes(channel)) throw new Error(`channel is invalid: ${channel}`);

  const platforms = manifest.platforms;
  const platform = platforms && platforms['windows-x86_64'];
  if (!platform || typeof platform !== 'object' || Array.isArray(platform)) {
    throw new Error('platforms.windows-x86_64 is missing');
  }
  if (typeof platform.url !== 'string' || !/^https?:\/\//.test(platform.url)) {
    throw new Error('platform url is invalid');
  }
  if (!/^[0-9a-f]{64}$/.test(String(platform.sha256 || ''))) {
    throw new Error('sha256 must be 64 lowercase hex');
  }
  const signature = String(platform.signature || '').replace(/\r/g, '').trim();
  if (signature.length < 40) throw new Error('minisign .sig is missing or too short');

  const rollout = Number(options.rollout);
  if (!Number.isInteger(rollout) || rollout < 0 || rollout > 100) {
    throw new Error('rollout must be an integer 0..100');
  }

  if (options.tag) {
    const marker = `/releases/download/${encodeURIComponent(String(options.tag))}/`;
    if (!platform.url.includes(marker)) {
      throw new Error(`platform url does not point to tag ${options.tag}`);
    }
  }

  if (options.sumsText) {
    const msiName = decodeURIComponent(basename(String(platform.url)));
    const line = `${platform.sha256}  ${msiName}`;
    if (!String(options.sumsText).includes(line)) {
      throw new Error(`SHA256SUMS.txt does not contain ${msiName} with the manifest sha256`);
    }
  }

  const next = {
    version,
    notes: String(manifest.notes || '').trim(),
    pub_date: options.pubDate || new Date().toISOString(),
    channel,
    rollout,
    platforms: {
      'windows-x86_64': {
        signature,
        url: platform.url,
        sha256: String(platform.sha256),
        size: Number(platform.size) || 0,
      },
    },
  };
  if (options.disabled === true) next.disabled = true;
  return next;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.manifest) throw new Error('--manifest is required');
  const source = resolve(args.manifest);
  const manifest = JSON.parse(readFileSync(source, 'utf8'));
  const promoted = promoteManifest(manifest, {
    rollout: args.rollout,
    disabled: args.disabled === true,
    pubDate: args['pub-date'],
    tag: args.tag,
    sumsText: args.sums ? readFileSync(resolve(args.sums), 'utf8') : '',
  });
  const out = resolve(args.out || args.manifest);
  writeFileSync(out, `${JSON.stringify(promoted, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    out,
    version: promoted.version,
    channel: promoted.channel,
    rollout: promoted.rollout,
    disabled: Boolean(promoted.disabled),
    sha256: promoted.platforms['windows-x86_64'].sha256,
  }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`promote-rollout: ${error.message}`);
    process.exit(1);
  }
}
