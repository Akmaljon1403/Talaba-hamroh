import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('runtime version is pinned consistently for Render and CI', () => {
  const nodeVersion = fs.readFileSync(path.join(root, '.node-version'), 'utf8').trim();
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.equal(nodeVersion, '24.24.0');
  assert.equal(packageJson.engines?.node, '>=24 <25');
});

test('staging Blueprint is isolated and cannot auto-deploy', () => {
  const blueprint = fs.readFileSync(path.join(root, 'render.staging.yaml'), 'utf8');

  assert.match(blueprint, /^\s*name:\s*fjsti-talaba-hamroh-staging\s*$/m);
  assert.match(blueprint, /^\s*branch:\s*chore\/professional-audit\s*$/m);
  assert.match(blueprint, /^\s*autoDeployTrigger:\s*off\s*$/m);
  assert.match(blueprint, /^\s*healthCheckPath:\s*\/health\s*$/m);

  for (const key of ['BOT_TOKEN', 'DATABASE_URL', 'ADMIN_TELEGRAM_IDS']) {
    const escapedKey = key.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const variableBlock = new RegExp(
      String.raw`- key:\s*${escapedKey}\s*\n\s*sync:\s*false`,
      'm'
    );
    assert.match(blueprint, variableBlock, `${key} must be supplied separately to staging`);
  }

  assert.doesNotMatch(blueprint, /^\\s*value:\\s*(?:\\d{8,}:[A-Za-z0-9_-]+|postgres(?:ql)?:\\/\\/)/im);
});
