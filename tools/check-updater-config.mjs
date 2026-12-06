#!/usr/bin/env node
/**
 * Release gate for the free-mode updater configuration.
 * Run with --allow-placeholder for local builds before the owner adds the
 * production minisign key; release CI must run without that flag.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED = {
  productName: 'Google-AI-Monitor',
  identifier: 'com.shtakan.googleaimonitor',
  publisher: 'shtakan',
  upgradeCode: '1C20C118-69EF-5D6B-B87E-72ECDC2A4AAA',
};
const EXPECTED_ENDPOINT = 'https://github.com/shtakan/google-ai-monitor/releases/latest/download/latest.json';
const PLACEHOLDER = 'REPLACE_WITH_PRODUCTION_MINISIGN_PUBLIC_KEY';

export function validateConfig(config, { allowPlaceholder = false } = {}) {
  const errors = [];
  const fail = (message) => errors.push(message);

  if (config.productName !== EXPECTED.productName) fail(`productName must be ${EXPECTED.productName}`);
  if (config.identifier !== EXPECTED.identifier) fail(`identifier must be ${EXPECTED.identifier}`);
  if (config.mainBinaryName !== 'pake-googleaimonitor') fail('mainBinaryName must stay pake-googleaimonitor');
  if (config.bundle?.publisher !== EXPECTED.publisher) fail(`publisher must be ${EXPECTED.publisher}`);
  if (config.bundle?.targets?.length !== 1 || config.bundle.targets[0] !== 'msi') {
    fail('bundle.targets must be exactly ["msi"]');
  }
  if (config.bundle?.createUpdaterArtifacts !== true) fail('createUpdaterArtifacts must be true');
  if (config.bundle?.windows?.wix?.upgradeCode !== EXPECTED.upgradeCode) {
    fail(`upgradeCode must stay ${EXPECTED.upgradeCode}`);
  }
  const updater = config.plugins?.updater;
  if (!updater) return [...errors, 'plugins.updater is missing'];
  if (updater.windows?.installMode !== 'passive') fail('updater windows.installMode must be "passive"');
  if (!Array.isArray(updater.endpoints) || updater.endpoints.length !== 1) {
    fail('updater must have exactly one stable endpoint');
  } else if (updater.endpoints[0] !== EXPECTED_ENDPOINT) {
    fail(`stable endpoint must stay ${EXPECTED_ENDPOINT}`);
  } else {
    for (const endpoint of updater.endpoints) {
      let parsed;
      try {
        parsed = new URL(endpoint);
      } catch {
        fail(`endpoint is not a URL: ${endpoint}`);
        continue;
      }
      if (parsed.protocol !== 'https:') fail(`endpoint must be HTTPS: ${endpoint}`);
      if (parsed.hostname !== 'github.com') fail(`endpoint must be on github.com: ${endpoint}`);
    }
  }
  if (!updater.pubkey) {
    fail('updater pubkey is missing');
  } else if (updater.pubkey === PLACEHOLDER) {
    if (!allowPlaceholder) {
      fail('updater pubkey is still the placeholder; add the production minisign key');
    }
  } else if (!/^[A-Za-z0-9+/=\r\n]+$/.test(updater.pubkey)) {
    fail('updater pubkey is not a base64 minisign public key');
  }
  if (updater.requireSignedVersion !== true) {
    fail('updater requireSignedVersion must be true');
  }
  if (updater.allowDowngrades === true) {
    fail('updater allowDowngrades must stay false');
  }
  if (updater.dangerousInsecureTransportProtocol === true) {
    fail('dangerousInsecureTransportProtocol must not be enabled in production');
  }
  if (updater.dangerousAcceptInvalidCerts === true) {
    fail('dangerousAcceptInvalidCerts must not be enabled in production');
  }
  return errors;
}

function main() {
  const allowPlaceholder = process.argv.includes('--allow-placeholder');
  const config = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const errors = validateConfig(config, { allowPlaceholder });
  if (errors.length) {
    for (const error of errors) console.error(`FAIL ${error}`);
    process.exit(1);
  }
  console.log(`Updater config OK: ${EXPECTED.productName}, MSI, passive, HTTPS, upgradeCode ${EXPECTED.upgradeCode}${allowPlaceholder ? ' (placeholder allowed)' : ''}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
