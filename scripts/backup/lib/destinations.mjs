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
// github-releases — zero-budget candidate: private repo, assets on a release
// tag "backups". 2 GB soft cap per asset; assets are private to repo readers.
// Requires: BACKUP_GITHUB_TOKEN (repo scope), BACKUP_GITHUB_REPO (owner/name),
// and the repo to exist. Never logs the token.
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
  async get(key) {
    const repo = this.repo();
    const releaseId = await this.releaseId('backups');
    const assetsRes = await this.api(`/repos/${repo}/releases/${releaseId}/assets?per_page=100`);
    const assets = await assetsRes.json();
    const asset = assets.find((a) => a.name === key);
    if (!asset) throw new Error(`backup asset not found: ${key}`);
    const res = await this.api(`/repos/${repo}/releases/assets/${asset.id}`, {
      headers: { Accept: 'application/octet-stream' },
    });
    return Buffer.from(await res.arrayBuffer());
  },
  async list() {
    const repo = this.repo();
    const releaseId = await this.releaseId('backups');
    const assetsRes = await this.api(`/repos/${repo}/releases/${releaseId}/assets?per_page=100`);
    const assets = await assetsRes.json();
    return assets
      .map((a) => ({ key: a.name, bytes: a.size, createdAt: a.created_at }))
      .sort((a, b) => a.key.localeCompare(b.key));
  },
  async delete(key, { apply = false } = {}) {
    if (!apply) return { dryRun: true, key };
    const repo = this.repo();
    const releaseId = await this.releaseId('backups');
    const assetsRes = await this.api(`/repos/${repo}/releases/${releaseId}/assets?per_page=100`);
    const assets = await assetsRes.json();
    const asset = assets.find((a) => a.name === key);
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
