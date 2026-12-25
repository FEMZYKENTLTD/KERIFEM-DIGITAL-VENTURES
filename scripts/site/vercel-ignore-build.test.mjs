import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ignoredBuildExitCode,
  verifyOwnerAuthorizedProductionCommit,
} from './vercel-ignore-build.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const commandPath = path.join(repoRoot, 'scripts/site/vercel-ignore-build.mjs');
const config = JSON.parse(readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
const repository = 'FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES';
const mergeSha = 'a'.repeat(40);
const headSha = 'b'.repeat(40);
const baseSha = 'c'.repeat(40);
const prNumber = 63;

assert.equal(
  config.ignoreCommand,
  'node scripts/site/vercel-ignore-build.mjs',
  'Vercel must use the tested production deployment guard',
);

const makeFixture = (overrides = {}) => {
  const associatedPrs = [
    {
      number: prNumber,
      merge_commit_sha: mergeSha,
      base: { ref: 'main', repo: { full_name: repository } },
      head: { sha: headSha, repo: { full_name: repository } },
    },
  ];
  const pull = {
    number: prNumber,
    state: 'closed',
    merged: true,
    merged_at: '2026-12-06T12:00:00Z',
    merged_by: { login: 'FEMZYKENTLTD' },
    merge_commit_sha: mergeSha,
    base: { ref: 'main', repo: { full_name: repository, sha: baseSha } },
    head: { sha: headSha, repo: { full_name: repository } },
  };
  const checkRuns = [
    ...['quality', 'gate-a (16)', 'gate-a (17)', 'Vercel Preview Comments'].map((name) => ({
      name,
      status: 'completed',
      conclusion: 'success',
      started_at: '2026-12-06T12:00:00Z',
      completed_at: '2026-12-06T12:01:00Z',
    })),
    { name: 'Supabase Preview', status: 'completed', conclusion: 'skipped' },
  ];
  const combinedStatus = {
    state: 'success',
    statuses: [{ context: 'Vercel', state: 'success' }],
  };
  const data = {
    associatedPrs,
    pull,
    checkRuns,
    combinedStatus,
    ...overrides,
  };
  const calls = [];
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url);
    const apiPath = parsed.pathname.replace(`/repos/${repository}`, '');
    calls.push({ url, options, apiPath });
    if (apiPath === `/commits/${mergeSha}/pulls`) {
      return { ok: true, json: async () => data.associatedPrs };
    }
    if (apiPath === `/pulls/${prNumber}`) {
      return { ok: true, json: async () => data.pull };
    }
    if (apiPath === `/commits/${headSha}/check-runs`) {
      return { ok: true, json: async () => ({ check_runs: data.checkRuns }) };
    }
    if (apiPath === `/commits/${headSha}/status`) {
      return { ok: true, json: async () => data.combinedStatus };
    }
    throw new Error(`Unexpected test URL: ${parsed.pathname}`);
  };
  return { data, calls, fetchImpl };
};

const validContext = {
  vercelEnv: 'production',
  gitRef: 'main',
  commitSha: mergeSha,
};

{
  const { calls, fetchImpl } = makeFixture();
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.deepEqual(result, {
    authorized: true,
    reason: 'owner_merged_pr_and_checks_verified',
    prNumber,
    headSha,
  });
  assert.equal(
    calls.length,
    4,
    'the guard checks PR association, owner merge, checks, and Preview status',
  );
  assert.ok(calls.every(({ options }) => !('Authorization' in options.headers)));
  assert.ok(calls.every(({ options }) => options.signal instanceof AbortSignal));
}

{
  const { calls, fetchImpl } = makeFixture();
  const result = await verifyOwnerAuthorizedProductionCommit({
    vercelEnv: 'preview',
    gitRef: 'main',
    commitSha: mergeSha,
    fetchImpl,
  });
  assert.equal(result.authorized, false);
  assert.equal(calls.length, 0, 'preview builds must not call the release API');
  assert.equal(ignoredBuildExitCode('preview', 'main', false), 1);
}

{
  const { calls, fetchImpl } = makeFixture();
  const result = await verifyOwnerAuthorizedProductionCommit({
    vercelEnv: 'production',
    gitRef: 'main',
    commitSha: undefined,
    fetchImpl,
  });
  assert.equal(result.reason, 'missing_or_invalid_commit_sha');
  assert.equal(calls.length, 0);
}

{
  const { data, fetchImpl } = makeFixture();
  data.associatedPrs = [];
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'no_associated_merged_pr');
}

{
  const { data, fetchImpl } = makeFixture();
  data.pull = { ...data.pull, merged_by: { login: 'another-maintainer' } };
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'owner_merge_not_verified');
}

{
  const { data, fetchImpl } = makeFixture();
  data.pull = { ...data.pull, merged: false, merged_at: null, state: 'open' };
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'owner_merge_not_verified');
}

{
  const { data, fetchImpl } = makeFixture();
  data.checkRuns = data.checkRuns.map((run) =>
    run.name === 'gate-a (16)' ? { ...run, conclusion: 'failure' } : run,
  );
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'required_checks_not_green');
}

{
  const { data, fetchImpl } = makeFixture();
  data.checkRuns = data.checkRuns.filter((run) => run.name !== 'quality');
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'required_checks_not_green');
}

{
  const { data, fetchImpl } = makeFixture();
  data.combinedStatus = { state: 'failure', statuses: [{ context: 'Vercel', state: 'failure' }] };
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'required_checks_not_green');
}

{
  const { data, fetchImpl } = makeFixture();
  data.combinedStatus = {
    state: 'success',
    statuses: [{ context: 'unrelated', state: 'success' }],
  };
  const result = await verifyOwnerAuthorizedProductionCommit({ ...validContext, fetchImpl });
  assert.equal(result.reason, 'required_checks_not_green');
}

{
  const result = await verifyOwnerAuthorizedProductionCommit({
    ...validContext,
    fetchImpl: async () => ({ ok: false, json: async () => ({ message: 'not disclosed' }) }),
  });
  assert.equal(result.reason, 'github_verification_unavailable');
}

{
  const { fetchImpl } = makeFixture();
  const result = await verifyOwnerAuthorizedProductionCommit({
    vercelEnv: 'production',
    gitRef: 'release-candidate',
    commitSha: mergeSha,
    fetchImpl,
  });
  assert.equal(result.reason, 'not_production_main');
}

assert.equal(ignoredBuildExitCode('production', 'main', true), 1);
assert.equal(ignoredBuildExitCode('production', 'main', false), 0);
assert.equal(ignoredBuildExitCode('production', 'release-candidate', true), 0);
assert.equal(ignoredBuildExitCode(undefined, 'main', true), 0);

const commandCases = [
  {
    name: 'production main fails closed without commit SHA',
    vercelEnv: 'production',
    gitRef: 'main',
    exitCode: 0,
  },
  {
    name: 'production target on non-main is skipped',
    vercelEnv: 'production',
    gitRef: 'release-candidate',
    exitCode: 0,
  },
  { name: 'main is skipped when VERCEL_ENV is absent', gitRef: 'main', exitCode: 0 },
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
  { name: 'Git preview proceeds without VERCEL_ENV', gitRef: 'arena/site-change', exitCode: 1 },
  { name: 'missing deployment context fails closed', exitCode: 0 },
];

for (const testCase of commandCases) {
  const env = { ...process.env };
  delete env.VERCEL_ENV;
  delete env.VERCEL_GIT_COMMIT_REF;
  delete env.VERCEL_GIT_COMMIT_SHA;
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

console.log(
  'Vercel deployment authorization guard: 18 authorization, status, and process checks passed.',
);
