import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const commandPath = path.join(repoRoot, 'scripts/site/vercel-ignore-build.mjs');
const config = JSON.parse(readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));

assert.equal(
  config.ignoreCommand,
  'node scripts/site/vercel-ignore-build.mjs',
  'Vercel must use the tested production deployment guard',
);

const cases = [
  {
    name: 'production target on main is skipped',
    vercelEnv: 'production',
    gitRef: 'main',
    exitCode: 0,
  },
  {
    name: 'production target is skipped regardless of ref',
    vercelEnv: 'production',
    gitRef: 'release-candidate',
    exitCode: 0,
  },
  {
    name: 'main is skipped when VERCEL_ENV is absent',
    gitRef: 'main',
    exitCode: 0,
  },
  {
    name: 'normal feature-branch preview proceeds',
    vercelEnv: 'preview',
    gitRef: 'arena/site-change',
    exitCode: 1,
  },
  {
    name: 'preview of main still proceeds as preview',
    vercelEnv: 'preview',
    gitRef: 'main',
    exitCode: 1,
  },
  {
    name: 'Git preview proceeds without VERCEL_ENV',
    gitRef: 'arena/site-change',
    exitCode: 1,
  },
  {
    name: 'missing deployment context fails closed',
    exitCode: 0,
  },
];

for (const testCase of cases) {
  const env = { ...process.env };
  delete env.VERCEL_ENV;
  delete env.VERCEL_GIT_COMMIT_REF;
  if (testCase.vercelEnv !== undefined) env.VERCEL_ENV = testCase.vercelEnv;
  if (testCase.gitRef !== undefined) env.VERCEL_GIT_COMMIT_REF = testCase.gitRef;

  const result = spawnSync(process.execPath, [commandPath], {
    cwd: repoRoot,
    encoding: 'utf8',
    env,
  });

  assert.equal(result.error, undefined, `${testCase.name}: command should launch`);
  assert.equal(result.status, testCase.exitCode, `${testCase.name}: exit code`);
  assert.equal(result.signal, null, `${testCase.name}: command should not be signalled`);
}

console.log(`Vercel deployment authorization guard: ${cases.length} cases passed.`);
