/**
 * Backup destination adapters. Pluggable interface — every adapter implements:
 *   id()                       stable adapter id
 *   configured()               boolean — env/credentials present?
 *   put(key, filePath|Buffer, {contentType}) -> { key, bytes }
 *   get(key) -> Buffer
 *   list(prefix) -> Array<{ key, bytes, createdAt, verified? }>
 *   delete(key) -> { dryRun?: boolean, key }
 *
 * Adapters never log secret values. `local` is for development/verification
 * only and does NOT satisfy off-site backup requirements. `github-releases`
 * is the documented zero-budget primary candidate (private repo). `b2` and
 * `r2` are documented specification stubs — they intentionally refuse to run
 * until credentials exist and the owner selects them.
 */
import fs from 'node:fs';
import path from 'node:path';

const ADAPTERS = {};

function register(adapter) {
  ADAPTERS[adapter.id()] = adapter;
}

// ---------------------------------------------------------------------------
// local — development & verification destination (never off-site)
// ---------------------------------------------------------------------------
const localAdapter = {
  id: () => 'local',
  configured: () => true,
  root() {
    const dir = process.env.BACKUP_LOCAL_DIR || path.join(process.cwd(), 'backup-artifacts');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  },
  describe() {
    return {
      id: 'local',
      offsite: false,
      zeroBudget: true,
      notes: 'Development/verification only. NOT an off-site backup.',
    };
  },
  async put(key, data) {
    const dest = path.join(this.root(), key);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const buf = Buffer.isBuffer(data) ? data : fs.readFileSync(data);
    fs.writeFileSync(dest, buf, { flag: 'wx' }); // never overwrite silently
    return { key, bytes: buf.length };
  },
  async get(key) {
    return fs.readFileSync(path.join(this.root(), key));
  },
  async list() {
    const root = this.root();
    const out = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) walk(full);
        else if (name.endsWith('.kern') || name.endsWith('.sha256')) {
          out.push({
            key: path.relative(root, full),
            bytes: stat.size,
            createdAt: stat.mtime.toISOString(),
          });
        }
      }
    };
    walk(root);
    return out.sort((a, b) => a.key.localeCompare(b.key));
  },
  async delete(key, { apply = false } = {}) {
    if (!apply) return { dryRun: true, key };
    const full = path.join(this.root(), key);
    if (fs.existsSync(full)) fs.rmSync(full);
    return { dryRun: false, key };
  },
};
register(localAdapter);

// ---------------------------------------------------------------------------
// The application repository. A backup destination must NEVER alias it.
export const APPLICATION_REPOSITORY = 'FEMZYKENTLTD/KERIFEM-DIGITAL-VENTURES';

const GITHUB_ANON_HEADERS = Object.freeze({
  Accept: 'application/vnd.github+json',
  'User-Agent': 'kerifem-backup-gate/1.0',
});

// github-releases — zero-budget candidate: private repo, assets on a release
// tag "backups". 2 GB soft cap per asset; assets are private to repo readers.
// Requires: BACKUP_GITHUB_TOKEN (FINE-GRAINED PAT scoped ONLY to the backup
// repo with Contents: read and write), BACKUP_GITHUB_REPO (owner/name), and
// the repo to exist, be PRIVATE, and be distinct from the application
// repository. Never logs the token.
// ---------------------------------------------------------------------------
const githubReleasesAdapter = {
  id: () => 'github-releases',
  configured() {
    return Boolean(process.env.BACKUP_GITHUB_TOKEN && process.env.BACKUP_GITHUB_REPO);
  },
  describe() {
    return {
      id: 'github-releases',
      offsite: true,
      zeroBudget: true,
      limits: { assetBytesSoftLimit: 2 * 1024 * 1024 * 1024, rateLimitPerHour: 5000 },
      notes:
        'Private repository assets. Create the repo + token yourself; nothing runs without them.',
    };
  },
  repo() {
    const repo = process.env.BACKUP_GITHUB_REPO;
    if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo))
      throw new Error('BACKUP_GITHUB_REPO must be "owner/name"');
    return repo;
  },
  token() {
    const t = process.env.BACKUP_GITHUB_TOKEN;
    if (!t) throw new Error('BACKUP_GITHUB_TOKEN is not set');
    return t;
  },
  /**
   * F9 security gate (owner decision 2026-12-01) — fail-closed.
   * Proves, before ANY upload/delete is permitted:
   *   1. the backup repo is NOT the application repository;
   *   2. the token is a fine-grained PAT (heuristic: github_pat_ prefix; classic ghp_ refused);
   *   3. the repo exists, is accessible, and its visibility is private;
   *   4. the repo is NOT reachable without credentials.
   * Throws on any doubt. Never logs the token or response bodies with secrets.
   */
  async assertBackupRepoSafe() {
    const repo = this.repo();
    const appRepo = (process.env.GITHUB_REPOSITORY || APPLICATION_REPOSITORY).trim().toLowerCase();
    if (
      repo.toLowerCase() === appRepo ||
      repo.toLowerCase() === APPLICATION_REPOSITORY.toLowerCase()
    ) {
      throw new Error(
        `refusing: BACKUP_GITHUB_REPO (${repo}) is the application repository — backups must live in a separate, dedicated private repository`,
      );
    }
    const token = this.token();
    if (token.startsWith('ghp_')) {
      throw new Error(
        'BACKUP_GITHUB_TOKEN looks like a classic PAT (ghp_…) — refusing. Use a fine-grained PAT scoped ONLY to the backup repository with Contents: read and write.',
      );
    }
    if (!token.startsWith('github_pat_')) {
      throw new Error(
        'BACKUP_GITHUB_TOKEN is not a fine-grained PAT (github_pat_…) — refusing. Classic PATs and opaque tokens are not accepted by this gate.',
      );
    }
    let meta;
    try {
      const res = await this.api(`/repos/${repo}`);
      meta = await res.json();
    } catch (err) {
      throw new Error(
        `cannot verify backup repository ${repo} (${String(err.message).slice(0, 200)}) — refusing (fail-closed)`,
      );
    }
    if (!meta || meta.private !== true) {
      throw new Error(
        `backup repository ${repo} is not private or its visibility cannot be established — refusing (fail-closed)`,
      );
    }
    if (meta.visibility && meta.visibility !== 'private') {
      throw new Error(
        `backup repository ${repo} reports visibility=${meta.visibility} — refusing (fail-closed)`,
      );
    }
    let anon;
    try {
      anon = await fetch(`${this.apiBase()}/repos/${repo}`, {
        headers: GITHUB_ANON_HEADERS,
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new Error(
        `cannot establish unauthenticated accessibility of ${repo} (${String(err.message).slice(0, 120)}) — refusing (fail-closed)`,
      );
    }
    if (anon.status === 200) {
      throw new Error(
        `backup repository ${repo} is reachable WITHOUT credentials (HTTP 200) — refusing (fail-closed)`,
      );
    }
    return { ok: true, repo, visibility: 'private', unauthenticatedStatus: anon.status };
  },
  /**
   * One-time, fail-closed bootstrap for the dedicated private backup repository.
   * It writes only a minimal README to a repository with no refs and no tags;
   * it never edits, deletes, or overwrites existing content. This seeds the
   * empty default branch so GitHub Releases can create the `backups` release.
   */
  async ensurePrivateBackupRepoInitialized() {
    const expectedRepo = 'FEMZYKENTLTD/kerifem-backups';
    const repo = this.repo();
    if (repo.toLowerCase() !== expectedRepo.toLowerCase()) {
      throw new Error(`refusing to initialize ${repo}; expected ${expectedRepo}`);
    }

    await this.assertBackupRepoSafe();
    const metaResponse = await this.api(`/repos/${repo}`);
    const meta = await metaResponse.json();
    const branch = meta.default_branch;
    if (!branch || !/^[A-Za-z0-9._-]+$/.test(branch)) {
      throw new Error('refusing to initialize: GitHub did not report a simple default branch name');
    }

    const branchRefPath = `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`;
    try {
      const existing = await this.api(branchRefPath);
      const ref = await existing.json();
      return { initialized: false, branch, commit: ref.object?.sha ?? null };
    } catch (error) {
      if (!String(error.message).includes('GitHub API 404')) throw error;
    }

    const [headsResponse, tagsResponse, releasesResponse] = await Promise.all([
      this.api(`/repos/${repo}/git/matching-refs/heads/`),
      this.api(`/repos/${repo}/git/matching-refs/tags/`),
      this.api(`/repos/${repo}/releases?per_page=100`),
    ]);
    const [heads, tags, releases] = await Promise.all([
      headsResponse.json(),
      tagsResponse.json(),
      releasesResponse.json(),
    ]);
    if (!Array.isArray(heads) || !Array.isArray(tags) || !Array.isArray(releases)) {
      throw new Error('refusing to initialize: GitHub returned an invalid repository listing');
    }
    if (heads.length > 0 || tags.length > 0 || releases.length > 0) {
      throw new Error(
        'refusing to initialize: the default branch is missing but the repository contains refs or releases; inspect it manually',
      );
    }

    const readme = [
      '# KERIFEM Backup Archive',
      '',
      'Private repository for encrypted KERIFEM backup release assets.',
      '',
      '- Backup artifacts are stored as private GitHub Release assets, not in Git history.',
      '- Keep this repository private and restrict access to authorized backup operators.',
      '- Never commit credentials, encryption keys, customer data, or plaintext backups.',
      '',
    ].join('\n');
    const blobResponse = await this.api(`/repos/${repo}/git/blobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: readme, encoding: 'utf-8' }),
    });
    const blob = await blobResponse.json();
    const treeResponse = await this.api(`/repos/${repo}/git/trees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tree: [{ path: 'README.md', mode: '100644', type: 'blob', sha: blob.sha }],
      }),
    });
    const tree = await treeResponse.json();
    const commitResponse = await this.api(`/repos/${repo}/git/commits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Initialize private backup repository',
        tree: tree.sha,
        parents: [],
      }),
    });
    const commit = await commitResponse.json();
    await this.api(`/repos/${repo}/git/refs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }),
    });

    const [refResponse, contentsResponse] = await Promise.all([
      this.api(branchRefPath),
      this.api(`/repos/${repo}/contents/README.md?ref=${encodeURIComponent(branch)}`),
    ]);
    const [createdRef, contents] = await Promise.all([refResponse.json(), contentsResponse.json()]);
    const readback =
      contents?.encoding === 'base64'
        ? Buffer.from(String(contents.content).replace(/\s/g, ''), 'base64').toString('utf8')
        : null;
    if (createdRef.object?.sha !== commit.sha || readback !== readme) {
      throw new Error('backup repository bootstrap read-back verification failed');
    }

    return { initialized: true, branch, commit: commit.sha };
  },
  /**
   * F9 post-upload verification — proves the named asset cannot be downloaded
   * without credentials. Throws (fail-closed) when it can be.
   */
  async verifyAssetNotPublic(key) {
    const repo = this.repo();
    const assets = await this.listAssets();
    const asset = assets.find((a) => a.name === key);
    if (!asset) return { found: false, status: null };
    let anon;
    try {
      anon = await fetch(`${this.apiBase()}/repos/${repo}/releases/assets/${asset.id}`, {
        headers: { Accept: 'application/octet-stream', 'User-Agent': 'kerifem-backup-gate/1.0' },
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new Error(
        `cannot establish public accessibility of asset ${key} (${String(err.message).slice(0, 120)}) — refusing to claim the backup is private (fail-closed)`,
      );
    }
    if (anon.status === 200) {
      throw new Error(
        `PUBLIC ASSET: ${key} (id ${asset.id}) downloads WITHOUT credentials (HTTP 200) — the backup is exposed. Investigate before any further backup.`,
      );
    }
    return { found: true, status: anon.status };
  },
  apiBase() {
    return (process.env.BACKUP_GITHUB_API_BASE || 'https://api.github.com').replace(/\/$/, '');
  },
  uploadsBase() {
    return (process.env.BACKUP_GITHUB_UPLOADS_BASE || 'https://uploads.github.com').replace(
      /\/$/,
      '',
    );
  },
  async api(pathname, init = {}) {
    const res = await fetch(`${this.apiBase()}${pathname}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token()}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub API ${res.status} for ${pathname}: ${body.slice(0, 300)}`);
    }
    return res;
  },
  async releaseId(tag = 'backups') {
    const repo = this.repo();
    const res = await this.api(`/repos/${repo}/releases/tags/${tag}`).catch(async (err) => {
      if (String(err.message).includes('404')) {
        const created = await this.api(`/repos/${repo}/releases`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tag_name: tag,
            name: 'KERIFEM automated backups',
            body: 'Encrypted backup artifacts for KERIFEM systems. Managed by .github/workflows/backup.yml. Do not edit manually.',
            draft: false,
            prerelease: false,
          }),
        });
        return created;
      }
      throw err;
    });
    const data = await res.json();
    return data.id;
  },
  async put(key, data) {
    const repo = this.repo();
    const buf = Buffer.isBuffer(data) ? data : fs.readFileSync(data);
    const releaseId = await this.releaseId('backups');
    const res = await fetch(
      `${this.uploadsBase()}/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token()}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/octet-stream',
        },
        body: buf,
        signal: AbortSignal.timeout(600000),
      },
    );
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub asset upload ${res.status}: ${body.slice(0, 300)}`);
    }
    return { key, bytes: buf.length };
  },
  async listAssets() {
    const repo = this.repo();
    const releaseId = await this.releaseId('backups');
    const out = [];
    for (let page = 1; page <= 10; page += 1) {
      const assetsRes = await this.api(
        `/repos/${repo}/releases/${releaseId}/assets?per_page=100&page=${page}`,
      );
      const assets = await assetsRes.json();
      if (!Array.isArray(assets) || assets.length === 0) break;
      out.push(...assets);
      if (assets.length < 100) break;
    }
    return out;
  },
  async get(key) {
    const repo = this.repo();
    const assets = await this.listAssets();
    const asset = assets.find((a) => a.name === key);
    if (!asset) throw new Error(`backup asset not found: ${key}`);
    const res = await this.api(`/repos/${repo}/releases/assets/${asset.id}`, {
      headers: { Accept: 'application/octet-stream' },
    });
    return Buffer.from(await res.arrayBuffer());
  },
  async list() {
    const assets = await this.listAssets();
    return assets
      .map((a) => ({ key: a.name, bytes: a.size, createdAt: a.created_at }))
      .sort((a, b) => a.key.localeCompare(b.key));
  },
  async delete(key, { apply = false } = {}) {
    if (!apply) return { dryRun: true, key };
    const assets = await this.listAssets();
    const asset = assets.find((a) => a.name === key);
    const repo = this.repo();
    if (asset) await this.api(`/repos/${repo}/releases/assets/${asset.id}`, { method: 'DELETE' });
    return { dryRun: false, key };
  },
};
register(githubReleasesAdapter);

// ---------------------------------------------------------------------------
// b2 / r2 — documented specification stubs (NOT implemented; see
// docs/backup-destinations-2026-12-01.md). They throw on purpose.
// ---------------------------------------------------------------------------
for (const id of ['b2', 'r2']) {
  register({
    id: () => id,
    configured: () => false,
    describe() {
      return {
        id,
        offsite: true,
        zeroBudget: true,
        implemented: false,
        notes:
          'Adapter spec documented; enable only after owner provisions the account + secrets. Never runs implicitly.',
      };
    },
    async put() {
      throw new Error(
        `${id} adapter is a documented stub — not enabled. See docs/backup-destinations-2026-12-01.md`,
      );
    },
    async get() {
      throw new Error(`${id} adapter is a documented stub`);
    },
    async list() {
      throw new Error(`${id} adapter is a documented stub`);
    },
    async delete() {
      throw new Error(`${id} adapter is a documented stub`);
    },
  });
}

export function getDestination(name) {
  const adapter = ADAPTERS[name];
  if (!adapter) {
    throw new Error(
      `unknown backup destination "${name}" (choose: ${Object.keys(ADAPTERS).join(', ')})`,
    );
  }
  return adapter;
}

export function listDestinations() {
  return Object.values(ADAPTERS).map((a) => ({ id: a.id(), ...(a.describe?.() ?? {}) }));
}
