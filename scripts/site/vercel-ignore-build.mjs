/**
 * Vercel's ignoreCommand exit status is inverted from a normal shell gate:
 * exit 0 skips the deployment; exit 1 allows the build to continue.
 *
 * The project owner authorizes production releases by merging a green PR to
 * `main` as FEMZYKENTLTD. For a production build, this script verifies the
 * exact Vercel commit against GitHub's immutable merged-PR record and checks
 * the PR head's required CI/Preview results. GitHub API failures are fail-closed.
 * Preview builds continue normally. No Vercel ignore step is disabled or bypassed.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPOSITORY = 'FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES';
const OWNER_LOGIN = 'FEMZYKENTLTD';
const MAIN_BRANCH = 'main';
const API_ROOT = `https://api.github.com/repos/${REPOSITORY}`;
const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const REQUIRED_CHECK_RUNS = ['quality', 'gate-a (16)', 'gate-a (17)', 'Vercel Preview Comments'];
const REQUIRED_STATUS_CONTEXTS = ['Vercel'];
const REQUEST_TIMEOUT_MS = 8_000;

function repositoryName(repo) {
  return typeof repo?.full_name === 'string' ? repo.full_name.toLowerCase() : '';
}

function isRepo(repo) {
  return repositoryName(repo) === REPOSITORY.toLowerCase();
}

function isSha(value) {
  return typeof value === 'string' && SHA_PATTERN.test(value);
}

async function githubJson(fetchImpl, path) {
  const response = await fetchImpl(`${API_ROOT}${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'KERIFEM-Vercel-Production-Guard',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response?.ok) throw new Error('github_api_unavailable');
  return response.json();
}

function latestRunForName(checkRuns, name) {
  return checkRuns
    .filter((run) => run?.name === name)
    .sort((left, right) => {
      const leftTime = Date.parse(left.completed_at ?? left.started_at ?? '') || 0;
      const rightTime = Date.parse(right.completed_at ?? right.started_at ?? '') || 0;
      return rightTime - leftTime;
    })[0];
}

function requiredChecksAreGreen(checkRuns, combinedStatus) {
  if (!Array.isArray(checkRuns)) return false;
  for (const name of REQUIRED_CHECK_RUNS) {
    const latest = latestRunForName(checkRuns, name);
    if (latest?.status !== 'completed' || latest?.conclusion !== 'success') return false;
  }

  if (combinedStatus?.state !== 'success' || !Array.isArray(combinedStatus.statuses)) return false;
  return REQUIRED_STATUS_CONTEXTS.every((context) =>
    combinedStatus.statuses.some(
      (status) => status?.context === context && status?.state === 'success',
    ),
  );
}

/**
 * Fail-closed authorization for a production Git-linked `main` deployment.
 * The deployment SHA must be the actual merge commit for one same-repository PR,
 * the PR must have been merged by the repo owner, and the PR head's required
 * checks/Preview must be green. The returned metadata is safe for build logs.
 */
export async function verifyOwnerAuthorizedProductionCommit({
  vercelEnv,
  gitRef,
  commitSha,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (vercelEnv !== 'production' || gitRef !== MAIN_BRANCH) {
    return { authorized: false, reason: 'not_production_main' };
  }
  if (!isSha(commitSha)) return { authorized: false, reason: 'missing_or_invalid_commit_sha' };
  if (typeof fetchImpl !== 'function')
    return { authorized: false, reason: 'github_api_unavailable' };

  try {
    const associatedPulls = await githubJson(fetchImpl, `/commits/${commitSha}/pulls?per_page=100`);
    if (!Array.isArray(associatedPulls) || associatedPulls.length === 0) {
      return { authorized: false, reason: 'no_associated_merged_pr' };
    }

    const matches = associatedPulls.filter(
      (pull) =>
        Number.isInteger(pull?.number) &&
        pull.merge_commit_sha?.toLowerCase() === commitSha.toLowerCase() &&
        pull.base?.ref === MAIN_BRANCH &&
        isRepo(pull.base?.repo) &&
        isRepo(pull.head?.repo),
    );
    if (matches.length !== 1) {
      return { authorized: false, reason: 'no_unique_same_repo_main_pr' };
    }

    const associated = matches[0];
    const pull = await githubJson(fetchImpl, `/pulls/${associated.number}`);
    if (
      pull?.number !== associated.number ||
      pull?.state !== 'closed' ||
      pull?.merged !== true ||
      typeof pull?.merged_at !== 'string' ||
      pull?.merged_by?.login?.toLowerCase() !== OWNER_LOGIN.toLowerCase() ||
      pull?.merge_commit_sha?.toLowerCase() !== commitSha.toLowerCase() ||
      pull?.base?.ref !== MAIN_BRANCH ||
      !isRepo(pull.base?.repo) ||
      !isRepo(pull.head?.repo) ||
      !isSha(pull.head?.sha)
    ) {
      return { authorized: false, reason: 'owner_merge_not_verified' };
    }

    const [checkRunResponse, combinedStatus] = await Promise.all([
      githubJson(fetchImpl, `/commits/${pull.head.sha}/check-runs?per_page=100`),
      githubJson(fetchImpl, `/commits/${pull.head.sha}/status`),
    ]);
    if (!requiredChecksAreGreen(checkRunResponse?.check_runs, combinedStatus)) {
      return { authorized: false, reason: 'required_checks_not_green' };
    }

    return {
      authorized: true,
      reason: 'owner_merged_pr_and_checks_verified',
      prNumber: pull.number,
      headSha: pull.head.sha,
    };
  } catch {
    // Do not print response bodies, request URLs, or environment data. A timeout,
    // rate limit, non-2xx response, or malformed payload must fail closed.
    return { authorized: false, reason: 'github_verification_unavailable' };
  }
}

/** Pure exit-code policy; callers must pass verified authorization explicitly. */
export function ignoredBuildExitCode(vercelEnv, gitRef, ownerAuthorized = false) {
  if (vercelEnv === 'preview') return 1;
  if (vercelEnv === 'production') {
    return gitRef === MAIN_BRANCH && ownerAuthorized ? 1 : 0;
  }
  if (gitRef === MAIN_BRANCH) return 0;
  if (typeof gitRef === 'string' && gitRef.trim() !== '') return 1;
  return 0;
}

async function runIgnoreCommand() {
  const vercelEnv = process.env.VERCEL_ENV;
  const gitRef = process.env.VERCEL_GIT_COMMIT_REF;
  const commitSha = process.env.VERCEL_GIT_COMMIT_SHA;
  const authorization = await verifyOwnerAuthorizedProductionCommit({
    vercelEnv,
    gitRef,
    commitSha,
  });
  const exitCode = ignoredBuildExitCode(vercelEnv, gitRef, authorization.authorized);

  if (exitCode === 0) {
    console.log(
      `Skipping Vercel deployment (environment: ${vercelEnv || 'unknown'}, ref: ${gitRef || 'unknown'}); production requires a same-repository main PR merged by ${OWNER_LOGIN} with green required checks. Authorization: ${authorization.reason}.`,
    );
  } else if (vercelEnv === 'production') {
    console.log(
      `Allowing owner-authorized production deployment for PR #${authorization.prNumber} (head ${authorization.headSha}); required checks passed.`,
    );
  } else {
    console.log(
      `Allowing Vercel preview build (environment: ${vercelEnv || 'unknown'}, ref: ${gitRef || 'unknown'}).`,
    );
  }
  return exitCode;
}

const invokedPath = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  runIgnoreCommand()
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch(() => {
      console.log('Skipping Vercel deployment; production authorization could not be verified.');
      process.exitCode = 0;
    });
}
