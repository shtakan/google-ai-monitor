import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { promoteManifest } from '../promote-rollout.mjs';

const TOOL = fileURLToPath(new URL('../promote-rollout.mjs', import.meta.url));

const SHA = 'a'.repeat(64);
const SIG = 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIG1pbmlzaWduCg==';
const TAG = 'v1.4.0';
const MSI = 'DeepSeek-Monitor_1.4.0_x64_en-US.msi';

function manifest(overrides = {}) {
  return {
    version: '1.4.0',
    notes: 'Test release',
    pub_date: '2026-12-05T00:00:00Z',
    channel: 'stable',
    rollout: 5,
    platforms: {
      'windows-x86_64': {
        signature: SIG,
        url: `https://github.com/shtakan/deepseek-monitor-desktop/releases/download/${TAG}/${MSI}`,
        sha256: SHA,
        size: 1234,
      },
    },
    ...overrides,
  };
}

test('promotes rollout and pub_date, preserves the binary contract', () => {
  const promoted = promoteManifest(manifest(), {
    rollout: 25,
    pubDate: '2026-12-12T00:00:00Z',
  });
  assert.equal(promoted.rollout, 25);
  assert.equal(promoted.pub_date, '2026-12-12T00:00:00Z');
  assert.equal(promoted.version, '1.4.0');
  assert.equal(promoted.notes, 'Test release');
  assert.equal(promoted.channel, 'stable');
  assert.deepEqual(promoted.platforms['windows-x86_64'], {
    signature: SIG,
    url: `https://github.com/shtakan/deepseek-monitor-desktop/releases/download/${TAG}/${MSI}`,
    sha256: SHA,
    size: 1234,
  });
});

test('disabled is explicit and can be removed', () => {
  const killed = promoteManifest(manifest({ disabled: true }), { rollout: 0, disabled: true });
  assert.equal(killed.disabled, true);
  assert.equal(killed.rollout, 0);
  const resumed = promoteManifest(killed, { rollout: 100, disabled: false });
  assert.equal(resumed.disabled, undefined);
});

test('validates tag and SHA256SUMS before publishing', () => {
  assert.doesNotThrow(() => promoteManifest(manifest(), {
    rollout: 25,
    tag: TAG,
    sumsText: `${SHA}  ${MSI}\n`,
  }));
  assert.throws(() => promoteManifest(manifest(), { rollout: 25, tag: 'v9.9.9' }), /does not point to tag/);
  assert.throws(() => promoteManifest(manifest(), {
    rollout: 25,
    sumsText: `${'b'.repeat(64)}  ${MSI}\n`,
  }), /SHA256SUMS/);
});

test('rejects malformed manifests and rollout values', () => {
  assert.throws(() => promoteManifest(null, { rollout: 25 }), /manifest must be an object/);
  assert.throws(() => promoteManifest(manifest({ version: '1.4' }), { rollout: 25 }), /SemVer/);
  assert.throws(() => promoteManifest(manifest({ channel: 'nightly' }), { rollout: 25 }), /channel/);
  assert.throws(() => promoteManifest(manifest({ platforms: {} }), { rollout: 25 }), /windows-x86_64/);
  assert.throws(() => promoteManifest(manifest(), { rollout: 101 }), /rollout/);
  assert.throws(() => promoteManifest(manifest(), { rollout: -1 }), /rollout/);
  assert.throws(() => promoteManifest(manifest(), { rollout: 'abc' }), /rollout/);
  const badSha = manifest();
  badSha.platforms['windows-x86_64'].sha256 = 'ABC';
  assert.throws(() => promoteManifest(badSha, { rollout: 25 }), /sha256/);
  const badSig = manifest();
  badSig.platforms['windows-x86_64'].signature = 'short';
  assert.throws(() => promoteManifest(badSig, { rollout: 25 }), /signature|\.sig/);
});

test('CLI rewrites the manifest in place', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-cm-rollout-'));
  const file = join(dir, 'latest.json');
  const sums = join(dir, 'SHA256SUMS.txt');
  writeFileSync(file, JSON.stringify(manifest(), null, 2));
  writeFileSync(sums, `${SHA}  ${MSI}\n`);
  const out = execFileSync(process.execPath, [
    TOOL,
    '--manifest', file,
    '--rollout', '25',
    '--tag', TAG,
    '--sums', sums,
  ], { encoding: 'utf8' });
  assert.match(out, /"rollout": 25/);
  const promoted = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(promoted.rollout, 25);
  assert.equal(promoted.platforms['windows-x86_64'].sha256, SHA);
});
