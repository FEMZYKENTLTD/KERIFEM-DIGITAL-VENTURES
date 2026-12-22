/**
 * Vercel's ignoreCommand contract is inverted from a normal shell gate:
 * exit 0 skips the deployment; exit 1 allows the build to continue.
 *
 * Production deployments stay blocked until the owner explicitly authorizes a
 * release. Git-backed preview deployments continue normally. Missing deployment
 * context is treated as production-risk and skipped (fail closed).
 */
export function ignoredBuildExitCode(vercelEnv, gitRef) {
  if (vercelEnv === 'preview') return 1;
  if (vercelEnv === 'production' || gitRef === 'main') return 0;
  if (typeof gitRef === 'string' && gitRef.trim() !== '') return 1;
  return 0;
}

const vercelEnv = process.env.VERCEL_ENV;
const gitRef = process.env.VERCEL_GIT_COMMIT_REF;
const exitCode = ignoredBuildExitCode(vercelEnv, gitRef);

if (exitCode === 0) {
  console.log(
    `Skipping Vercel deployment (environment: ${vercelEnv || 'unknown'}, ref: ${gitRef || 'unknown'}); production release requires explicit owner authorization.`,
  );
} else {
  console.log(
    `Allowing Vercel preview build (environment: ${vercelEnv || 'unknown'}, ref: ${gitRef || 'unknown'}).`,
  );
}

process.exitCode = exitCode;
