import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildManifest,
  checksumLine,
  parseArgs,
  sha256,
} from '../make-update-manifest.mjs';

const SIG = 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIG1pbmlzaWduCg==';

function base(overrides = {}) {
  return buildManifest({
    version: '1.4.0',
    msiName: 'Google-AI-Monitor_1.3.0_x64_en-US.msi',
    signature: SIG,
    notes: 'Test release',
    repo: 'shtakan/google-ai-monitor',
    tag: 'v1.4.0',
    rollout: 100,
    channel: 'stable',
    sha256: 'a'.repeat(64),
    size: 1234,
    pubDate: '2026-12-05T00:00:00Z',
    ...overrides,
  });
}

test('stable manifest matches the Tauri static format', () => {
  const manifest = base();
  assert.equal(manifest.version, '1.4.0');
  assert.equal(manifest.pub_date, '2026-12-05T00:00:00Z');
  assert.equal(manifest.rollout, 100);
  assert.equal(manifest.disabled, undefined);
  const platform = manifest.platforms['windows-x86_64'];
  assert.equal(platform.signature, SIG);
  assert.equal(platform.sha256, 'a'.repeat(64));
  assert.equal(platform.size, 1234);
  assert.equal(
    platform.url,
    'https://github.com/shtakan/google-ai-monitor/releases/download/v1.4.0/Google-AI-Monitor_1.3.0_x64_en-US.msi',
  );
});

test('canary and kill-switch fields are explicit', () => {
  assert.equal(base({ rollout: 5 }).rollout, 5);
  assert.equal(base({ disabled: true }).disabled, true);
  assert.equal(base({ channel: 'beta' }).channel, 'beta');
});

test('rejects a malformed version, missing signature and bad rollout', () => {
  assert.throws(() => base({ version: '1.4' }), /SemVer/);
  assert.throws(() => base({ signature: '' }), /signature|\.sig/);
  assert.throws(() => base({ rollout: 101 }), /rollout/);
  assert.throws(() => base({ channel: 'nightly' }), /channel/);
  assert.throws(() => base({ sha256: 'ABC' }), /sha256/);
});

test('checksums use the sha256sum -c format', () => {
  assert.equal(
    checksumLine('b'.repeat(64), 'Google-AI-Monitor.msi'),
    `${'b'.repeat(64)}  Google-AI-Monitor.msi\n`,
  );
  assert.equal(
    sha256(Buffer.from('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('argument parser handles flags and values', () => {
  assert.deepEqual(
    parseArgs(['--version', '1.4.0', '--rollout', '5', '--disabled']),
    { version: '1.4.0', rollout: '5', disabled: true },
  );
  assert.throws(() => parseArgs(['--version']), /missing value/);
});
