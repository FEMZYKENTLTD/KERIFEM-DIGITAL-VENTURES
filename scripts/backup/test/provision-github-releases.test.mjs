/**
 * Unit tests for the private GitHub Releases destination bootstrap.
 * Uses an in-process mock API; it never contacts GitHub or changes a repository.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';

const token = 'github_pat_mock';
let repoPrivate = true;
let defaultBranch = 'main';
let anonymousRepoStatus = 404;
let extraHeads = [];
let extraTags = [];
let extraReleases = [];
let branchCommit = null;
let writes = 0;
let readmeBytes = null;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://mock');
  const authorized = req.headers.authorization === `Bearer ${token}`;
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const readBody = async () => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  };

  if (req.method === 'GET' && url.pathname === '/repos/FEMZYKENTLTD/kerifem-backups') {
    if (!authorized) return json(anonymousRepoStatus, { message: 'Not Found' });
    return json(200, {
      full_name: 'FEMZYKENTLTD/kerifem-backups',
      private: repoPrivate,
      visibility: repoPrivate ? 'private' : 'public',
      default_branch: defaultBranch,
    });
  }
  if (!authorized) return json(401, { message: 'bad credentials' });

  if (req.method === 'GET' && url.pathname.endsWith('/git/ref/heads/main')) {
    return branchCommit
      ? json(200, { ref: 'refs/heads/main', object: { sha: branchCommit } })
      : json(404, { message: 'Not Found' });
  }
  if (req.method === 'GET' && url.pathname.endsWith('/git/matching-refs/heads/')) {
    return json(200, branchCommit ? [{ ref: 'refs/heads/main' }, ...extraHeads] : extraHeads);
  }
  if (req.method === 'GET' && url.pathname.endsWith('/git/matching-refs/tags/')) {
    return json(200, extraTags);
  }
  if (req.method === 'GET' && url.pathname.endsWith('/releases')) {
    return json(200, extraReleases);
  }
  if (req.method === 'POST' && url.pathname.endsWith('/git/blobs')) {
    writes += 1;
    const body = JSON.parse(await readBody());
    readmeBytes = Buffer.from(body.content, body.encoding);
    return json(201, { sha: 'blob-sha' });
  }
  if (req.method === 'POST' && url.pathname.endsWith('/git/trees')) {
    writes += 1;
    return json(201, { sha: 'tree-sha' });
  }
  if (req.method === 'POST' && url.pathname.endsWith('/git/commits')) {
    writes += 1;
    return json(201, { sha: 'commit-sha' });
  }
  if (req.method === 'POST' && url.pathname.endsWith('/git/refs')) {
    writes += 1;
    const body = JSON.parse(await readBody());
    assert.equal(body.ref, 'refs/heads/main');
    assert.equal(body.sha, 'commit-sha');
    branchCommit = body.sha;
    return json(201, { ref: body.ref, object: { sha: body.sha } });
  }
  if (req.method === 'GET' && url.pathname.endsWith('/contents/README.md')) {
    return readmeBytes
      ? json(200, {
          path: 'README.md',
          encoding: 'base64',
          content: readmeBytes.toString('base64'),
        })
      : json(404, { message: 'Not Found' });
  }

  return json(404, { message: `unhandled ${req.method} ${url.pathname}` });
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const oldEnv = {
  BACKUP_GITHUB_API_BASE: process.env.BACKUP_GITHUB_API_BASE,
  BACKUP_GITHUB_REPO: process.env.BACKUP_GITHUB_REPO,
  BACKUP_GITHUB_TOKEN: process.env.BACKUP_GITHUB_TOKEN,
};
process.env.BACKUP_GITHUB_API_BASE = `http://127.0.0.1:${server.address().port}`;
process.env.BACKUP_GITHUB_REPO = 'FEMZYKENTLTD/kerifem-backups';
process.env.BACKUP_GITHUB_TOKEN = token;

try {
  const { getDestination } = await import('../lib/destinations.mjs');
  const destination = getDestination('github-releases');

  const initialized = await destination.ensurePrivateBackupRepoInitialized();
  assert.deepEqual(initialized, { initialized: true, branch: 'main', commit: 'commit-sha' });
  assert.equal(readmeBytes.toString('utf8').includes('Private repository'), true);
  assert.equal(writes, 4, 'one README blob, tree, commit, and ref were created');

  const repeat = await destination.ensurePrivateBackupRepoInitialized();
  assert.deepEqual(repeat, { initialized: false, branch: 'main', commit: 'commit-sha' });
  assert.equal(writes, 4, 'an existing default branch is never rewritten');

  process.env.BACKUP_GITHUB_REPO = 'FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES';
  await assert.rejects(
    () => destination.ensurePrivateBackupRepoInitialized(),
    /expected FEMZYKENTLTD\/kerifem-backups/,
  );

  process.env.BACKUP_GITHUB_REPO = 'FEMZYKENTLTD/kerifem-backups';
  repoPrivate = false;
  await assert.rejects(() => destination.ensurePrivateBackupRepoInitialized(), /not private/);
  repoPrivate = true;

  anonymousRepoStatus = 200;
  await assert.rejects(
    () => destination.ensurePrivateBackupRepoInitialized(),
    /reachable WITHOUT credentials/,
  );
  anonymousRepoStatus = 404;

  process.env.BACKUP_GITHUB_TOKEN = 'ghp_classic_token';
  await assert.rejects(() => destination.ensurePrivateBackupRepoInitialized(), /classic PAT/);
  process.env.BACKUP_GITHUB_TOKEN = token;

  branchCommit = null;
  extraHeads = [{ ref: 'refs/heads/legacy' }];
  await assert.rejects(() => destination.ensurePrivateBackupRepoInitialized(), /contains refs/);
  assert.equal(writes, 4, 'a repository with existing refs is never modified');
  extraHeads = [];

  extraReleases = [{ id: 42 }];
  await assert.rejects(
    () => destination.ensurePrivateBackupRepoInitialized(),
    /contains refs or releases/,
  );
  assert.equal(writes, 4, 'a repository with existing releases is never modified');
  extraReleases = [];

  defaultBranch = null;
  await assert.rejects(
    () => destination.ensurePrivateBackupRepoInitialized(),
    /did not report a simple default branch/,
  );
  assert.equal(writes, 4, 'an unknown default branch is never guessed');

  console.log('provision-github-releases.test OK');
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  for (const [name, value] of Object.entries(oldEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}
