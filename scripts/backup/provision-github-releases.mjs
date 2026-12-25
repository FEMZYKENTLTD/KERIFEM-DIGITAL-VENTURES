#!/usr/bin/env node
/**
 * Safely initialize the dedicated private GitHub Releases backup repository.
 *
 * This one-time helper writes only a minimal README commit, and only when the
 * repository is verified private, matches the configured dedicated destination,
 * has a reported default branch, and has no existing branch/tag refs. It never
 * prints the token and never uploads backup data. Existing repositories are
 * left untouched. The actual backup remains a separate workflow step.
 */
import { getDestination } from './lib/destinations.mjs';

const destination = getDestination('github-releases');

try {
  if (!destination.configured()) {
    throw new Error('GitHub Releases destination credentials are not configured');
  }
  const result = await destination.ensurePrivateBackupRepoInitialized();
  console.log(
    JSON.stringify({
      ok: true,
      repo: 'FEMZYKENTLTD/kerifem-backups',
      visibility: 'private',
      unauthenticatedAccess: 'not publicly accessible',
      ...result,
    }),
  );
} catch (error) {
  console.error(`Private backup repository bootstrap stopped safely: ${String(error.message)}`);
  process.exitCode = 1;
}
