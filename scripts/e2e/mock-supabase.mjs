/**
 * Disposable in-memory Supabase/PostgREST mock for E2E verification.
 * NOT for production. Emulates just enough PostgREST + Auth for the app to
 * run its real code paths locally: REST resources, filters, HEAD counts,
 * upserts with duplicate suppression, embeds, rpc/enquiry_metrics, and the
 * /auth/v1/user endpoint @supabase/ssr calls for owner sessions.
 *
 * All data lives in memory and is discarded on exit — nothing touches
 * production.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

function coerce(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (/^-?\d+\.\d+$/.test(value)) return Number(value);
  return value;
}

function parseList(raw) {
  // in.(a,b,"c d") — naive but sufficient for our filter values (no commas/quotes inside)
  const inner = raw.replace(/^in\.\(/, '').replace(/\)$/, '');
  return inner.split(',').map((s) => coerce(s.replace(/^"|"$/g, '')));
}

function matchesFilter(row, key, rawValues) {
  for (const raw of rawValues) {
    if (raw === 'is.null') {
      if (row[key] !== null && row[key] !== undefined) return false;
      continue;
    }
    if (raw === 'not.is.null') {
      if (row[key] === null || row[key] === undefined) return false;
      continue;
    }
    if (raw.startsWith('eq.')) {
      if (String(row[key] ?? '') !== raw.slice(3)) return false;
      continue;
    }
    if (raw.startsWith('neq.')) {
      if (String(row[key] ?? '') === raw.slice(4)) return false;
      continue;
    }
    if (raw.startsWith('gte.')) {
      if (String(row[key] ?? '') < raw.slice(4)) return false;
      continue;
    }
    if (raw.startsWith('lte.')) {
      if (String(row[key] ?? '') > raw.slice(4)) return false;
      continue;
    }
    if (raw.startsWith('gt.')) {
      if (String(row[key] ?? '') <= raw.slice(3)) return false;
      continue;
    }
    if (raw.startsWith('lt.')) {
      if (String(row[key] ?? '') >= raw.slice(3)) return false;
      continue;
    }
    if (raw.startsWith('in.(')) {
      if (
        !parseList(raw)
          .map(String)
          .includes(String(row[key] ?? ''))
      )
        return false;
      continue;
    }
    if (raw.startsWith('ilike.')) {
      const needle = raw.slice(6).replace(/\*/g, '').toLowerCase();
      if (
        !String(row[key] ?? '')
          .toLowerCase()
          .includes(needle)
      )
        return false;
      continue;
    }
    // Unknown operator — do not match silently.
    return false;
  }
  return true;
}

const EMBEDS = {
  growth_prospects: { table: 'growth_prospects', fk: 'prospect_id', columns: ['name'] },
  growth_proposals: { table: 'growth_proposals', fk: 'proposal_id', columns: ['title', 'status'] },
  growth_projects: { table: 'growth_projects', fk: 'project_id', columns: ['name'] },
};

function applyEmbed(db, rows, sourceTable, embedKey, columnList) {
  const spec = EMBEDS[embedKey];
  if (!spec) return rows;
  // source row carries the FK for this relation (e.g. prospect_id → growth_prospects.id)
  return rows.map((row) => {
    const related = db[spec.table].find((r) => r.id === row[spec.fk]);
    const picked = {};
    for (const col of columnList ?? spec.columns) picked[col] = related?.[col] ?? null;
    return { ...row, [embedKey]: related ? picked : null };
  });
}

export function createMockSupabase() {
  const fault = { auditReady: false, lifecycleReady: false, accessAudit: false };
  // Rejects every request whose bearer token is not the owner token, so the
  // server-side authorization path can be exercised (RLS is emulated by the
  // adapter's owner check, not by row policies).
  let requireOwnerToken = false;
  const authRejected = (req) =>
    requireOwnerToken && req.headers.authorization !== 'Bearer e2e-test-token';
  const tables = {
    enquiries: [],
    growth_prospects: [],
    growth_task_assignments: [],
    growth_notifications: [],
    growth_notification_preferences: [
      {
        id: 1,
        in_app_enabled: true,
        assignment_alert: true,
        due_today_alert: true,
        overdue_alert: true,
        email_digest: false,
        updated_at: nowIso(),
      },
    ],
    growth_documents: [],
    growth_document_events: [],
    growth_evidence: [],
    growth_activity: [],
    growth_tasks: [],
    growth_campaigns: [],
    growth_contacts: [],
    growth_opportunities: [],
    growth_communications: [],
    growth_notes: [],
    growth_tags: [],
    growth_prospect_tags: [],
    growth_proposals: [],
    growth_proposal_revisions: [],
    growth_projects: [],
    growth_milestones: [],
    growth_project_tasks: [],
    growth_onboarding_checklist: [],
    growth_retention_reviews: [],
    growth_agent_runs: [],
    growth_hunter_contacts: [],
    growth_hunter_contact_requests: [],
    growth_discovery_requests: [],
    growth_deletion_audit: [],
    growth_gmail_connection: [],
    growth_gmail_connection_audit: [],
    site_analytics_events: [],
    site_analytics_sessions: [],
  };
  const activitySeq = { value: 1 };
  const tableSeq = { documentsEvents: { value: 1 }, storageTokens: { value: 1 } };
  const storageObjects = new Map();

  const OWNER = {
    id: 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'femzykenterprisesltd@gmail.com',
    email_confirmed_at: '2026-11-01T00:00:00.000Z',
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: '2026-11-01T00:00:00.000Z',
  };

  function viewCampaignAttribution() {
    const counts = new Map();
    for (const row of tables.enquiries) {
      if (row.deleted_at) continue;
      const campaign =
        (row.payload?.attribution?.campaign ?? '').trim().toLowerCase() || '(direct / untagged)';
      const entry = counts.get(campaign) ?? {
        campaign,
        enquiries: 0,
        first_enquiry_at: null,
        last_enquiry_at: null,
      };
      entry.enquiries += 1;
      entry.first_enquiry_at = entry.first_enquiry_at ?? row.created_at;
      if (!entry.first_enquiry_at || row.created_at < entry.first_enquiry_at)
        entry.first_enquiry_at = row.created_at;
      if (!entry.last_enquiry_at || row.created_at > entry.last_enquiry_at)
        entry.last_enquiry_at = row.created_at;
      counts.set(campaign, entry);
    }
    return [...counts.values()].sort((a, b) => b.enquiries - a.enquiries);
  }

  // Mirrors 20261220130253_20261201000007_audit_event_integrity: the audit row is derived from the changed row and
  // the session identity, never from a client-supplied actor.
  function logLifecycle(table, row, previous) {
    const actor = OWNER.id;
    let subject = null;
    let event = null;
    const fromProject = () =>
      tables.growth_projects.find((p) => p.id === row.project_id)?.prospect_id ?? null;
    switch (table) {
      case 'growth_contacts':
        subject = row.prospect_id;
        event = 'crm_contact_added';
        break;
      case 'growth_communications':
        subject = row.prospect_id;
        event = 'crm_communication';
        break;
      case 'growth_notes':
        subject = row.prospect_id;
        event = 'crm_note_added';
        break;
      case 'growth_opportunities':
        subject = row.prospect_id;
        if (!previous) event = 'crm_opportunity_created';
        else if (previous.stage !== row.stage) event = 'crm_opportunity_stage';
        break;
      case 'growth_proposals':
        subject = row.prospect_id;
        if (!previous) event = 'crm_proposal_created';
        else if (previous.status !== row.status) event = 'crm_proposal_status';
        break;
      case 'growth_projects':
        subject = row.prospect_id;
        if (!previous) event = 'crm_project_created';
        else if (previous.status !== row.status) event = 'project_status';
        break;
      case 'growth_milestones':
        subject = fromProject();
        event = !previous
          ? 'milestone_added'
          : previous.status !== row.status
            ? 'milestone_status'
            : null;
        break;
      case 'growth_project_tasks':
        subject = fromProject();
        event = !previous
          ? 'project_task_added'
          : previous.status !== row.status
            ? 'project_task_status'
            : null;
        break;
      case 'growth_onboarding_checklist':
        subject = fromProject();
        if (!previous) event = 'onboarding_started';
        else
          event =
            previous.items !== row.items || previous.status !== row.status
              ? 'onboarding_updated'
              : null;
        break;
      case 'growth_retention_reviews':
        subject = fromProject();
        event = 'retention_review';
        break;
      case 'growth_documents':
        subject =
          row.entity_type === 'prospect'
            ? row.entity_id
            : (tables.growth_projects.find((p) => p.id === row.entity_id)?.prospect_id ?? null);
        if (!previous) event = 'document_uploaded';
        else if (!previous.deleted_at && row.deleted_at) event = 'document_deleted';
        else if (previous.deleted_at && !row.deleted_at) event = 'document_restored';
        break;
      case 'growth_tasks':
        if (previous && previous.assignee !== row.assignee) {
          subject = row.prospect_id;
          event = 'task_assigned';
        }
        break;
      default:
        return;
    }
    if (subject && event)
      insertRows('growth_activity', [
        { prospect_id: subject, actor_id: actor, event, detail: `${table}:${row.id}` },
      ]);
  }

  function insertRows(table, rows) {
    const inserted = [];
    for (const input of rows) {
      if (table === 'site_analytics_events') {
        const dupe = tables.site_analytics_events.find((r) => r.dedupe_key === input.dedupe_key);
        if (dupe) {
          continue; // resolution=ignore-duplicates
        }
      }
      if (table === 'site_analytics_sessions') {
        const existing = tables.site_analytics_sessions.find(
          (r) => r.session_id === input.session_id,
        );
        if (existing) {
          Object.assign(existing, input, { first_seen: existing.first_seen });
          continue; // merge-duplicates
        }
      }
      const row = { ...input };
      if (table === 'site_analytics_events') row.id = tables.site_analytics_events.length + 1;
      if (table === 'growth_activity') row.id = activitySeq.value++;
      if (
        [
          'growth_prospects',
          'growth_opportunities',
          'growth_contacts',
          'growth_communications',
          'growth_notes',
          'growth_tags',
          'growth_proposals',
          'growth_proposal_revisions',
          'growth_projects',
          'growth_milestones',
          'growth_project_tasks',
          'growth_onboarding_checklist',
          'growth_retention_reviews',
          'growth_evidence',
          'growth_campaigns',
        ].includes(table)
      ) {
        row.id = row.id ?? uuid();
      } else if (table === 'growth_document_events') {
        row.id = tableSeq.documentsEvents.value++;
      } else if (!row.id && table !== 'enquiries') {
        row.id = row.id ?? uuid();
      }
      if (table === 'enquiries') {
        row.id = uuid();
        row.created_at = nowIso();
        row.deleted_at = null;
        row.workflow_status = row.workflow_status ?? 'new';
        row.notification = row.notification ?? 'not_configured';
        row.notification_detail = row.notification_detail ?? {};
      } else {
        row.created_at = row.created_at ?? nowIso();
        row.updated_at = row.updated_at ?? nowIso();
      }
      tables[table].push(row);
      logLifecycle(table, row, null);
      if (table === 'growth_documents')
        insertRows('growth_document_events', [
          {
            document_id: row.id,
            event: 'uploaded',
            actor: 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
            detail: 'Document uploaded',
          },
        ]);
      inserted.push(row);
    }
    return inserted;
  }

  function handleRest(req, res, url) {
    if (authRejected(req)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: 'JWT required', code: 'PGRST301' }));
      return true;
    }
    const table = decodeURIComponent(url.pathname.replace(/^\/rest\/v1\//, ''));
    if (!table || table.startsWith('rpc/')) return false;

    const send = (status, body, headers = {}) => {
      const text = body === undefined ? '' : JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(text);
    };

    const viewName = table;
    if (viewName === 'growth_campaign_attribution') {
      return send(200, viewCampaignAttribution());
    }
    if (!(viewName in tables)) return send(404, { message: `relation ${viewName} does not exist` });

    const select = url.searchParams.get('select') ?? '*';
    const orderParam = url.searchParams.getAll('order');
    const limit = url.searchParams.get('limit');
    const tableRows = tables[viewName];

    // collect filters
    const filters = [];
    for (const [key, value] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(key)) continue;
      filters.push([key, url.searchParams.getAll(key)]);
    }

    const query = () => {
      let rows = tableRows.filter((row) =>
        filters.every(([key, values]) => matchesFilter(row, key, values)),
      );
      for (const orderRaw of [...orderParam].reverse()) {
        const [column, dir = 'asc'] = String(orderRaw).split('.');
        rows = [...rows].sort((a, b) => {
          const av = a[column] ?? '';
          const bv = b[column] ?? '';
          const cmp = String(av).localeCompare(String(bv));
          return dir.startsWith('desc') ? -cmp : cmp;
        });
      }
      if (limit) rows = rows.slice(0, Number(limit));
      return rows;
    };

    const prefer = String(req.headers['prefer'] ?? '');

    if (req.method === 'HEAD') {
      const rows = query();
      res.writeHead(200, { 'content-range': `*/${rows.length}` });
      return res.end();
    }

    if (req.method === 'GET') {
      let rows = query();
      const embedRegex = /([a-z_]+)\(([^)]*)\)/g;
      let match;
      while ((match = embedRegex.exec(select))) {
        rows = applyEmbed(
          tables,
          rows,
          viewName,
          match[1],
          match[2].split(',').map((s) => s.trim()),
        );
      }
      const wantsObject = String(req.headers.accept ?? '').includes(
        'application/vnd.pgrst.object+json',
      );
      if (wantsObject) {
        if (rows.length === 1) return send(200, rows[0]);
        return send(406, {
          code: 'PGRST116',
          message: 'JSON object requested, multiple (or no) rows returned',
          hint: null,
          details: null,
        });
      }
      if (prefer.includes('count=exact')) {
        return send(200, rows, {
          'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}`,
        });
      }
      return send(200, rows);
    }

    let bodyText = '';
    req.on('data', (chunk) => (bodyText += chunk));
    req.on('end', () => {
      let parsed = null;
      try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        parsed = null;
      }
      const inputRows = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];

      if (req.method === 'POST') {
        const inserted = insertRows(viewName, inputRows);
        const wantsObject = String(req.headers.accept ?? '').includes(
          'application/vnd.pgrst.object+json',
        );
        if (prefer.includes('return=representation')) {
          if (wantsObject) return send(201, inserted[0] ?? null);
          return send(201, inserted);
        }
        return send(201, prefer.includes('return=minimal') ? undefined : inserted);
      }
      if (req.method === 'PATCH') {
        const rows = query();
        for (const row of rows) {
          const wasDeleted = row.deleted_at;
          const previous = { ...row };
          Object.assign(row, inputRows[0] ?? {}, { updated_at: nowIso() });
          if (viewName === 'growth_documents' && !wasDeleted && row.deleted_at)
            insertRows('growth_document_events', [
              {
                document_id: row.id,
                event: 'deleted',
                actor: 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
                detail: 'Document deleted',
              },
            ]);
          logLifecycle(viewName, row, previous);
        }
        if (prefer.includes('return=representation')) {
          const wantsObject = String(req.headers.accept ?? '').includes(
            'application/vnd.pgrst.object+json',
          );
          if (wantsObject) {
            if (rows.length === 1) return send(200, rows[0]);
            return send(406, {
              code: 'PGRST116',
              message: 'JSON object requested, multiple (or no) rows returned',
            });
          }
          return send(200, rows);
        }
        return send(204, undefined);
      }
      if (req.method === 'DELETE') {
        const rows = query();
        const remaining = tables[viewName].filter((row) => !rows.includes(row));
        tables[viewName] = remaining;
        return send(204, undefined);
      }
      send(405, { message: 'method not allowed' });
    });
    return true;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;

    if (path === '/__inspect') {
      const summary = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(summary));
    }
    if (path.startsWith('/__inspect/')) {
      const table = path.slice('/__inspect/'.length);
      if (!(table in tables)) {
        res.writeHead(404);
        return res.end('{}');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(tables[table], null, 2));
    }

    // GoTrue: the subset @supabase/ssr exercises for owner sessions.
    if (path === '/auth/v1/user') {
      if (req.headers.authorization === 'Bearer e2e-test-token') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(OWNER));
      }
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ message: 'invalid JWT', error: 'invalid_token' }));
    }
    if (path === '/auth/v1/token') {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({
          error: 'invalid_grant',
          error_description: 'mock — token endpoint disabled',
        }),
      );
    }

    if (path.startsWith('/rest/v1/rpc/') && authRejected(req)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ message: 'JWT required', code: 'PGRST301' }));
    }
    if (path.startsWith('/storage/v1/object/') && authRejected(req)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ message: 'JWT required' }));
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const fn = path.slice('/rest/v1/rpc/'.length);
      if (fn === 'growth_lifecycle_audit_ready') {
        if (fault.lifecycleReady) {
          res.writeHead(503, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ message: 'synthetic audit failure' }));
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('true');
      }
      if (fn === 'growth_document_audit_ready') {
        if (fault.auditReady) {
          res.writeHead(503, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ message: 'synthetic audit failure' }));
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('true');
      }
      if (fn === 'growth_authorize_document_access') {
        if (fault.accessAudit) {
          res.writeHead(503, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ message: 'synthetic audit failure' }));
        }
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          const id = JSON.parse(body).p_document;
          const doc = tables.growth_documents.find((row) => row.id === id && !row.deleted_at);
          if (!doc) {
            res.writeHead(404, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ message: 'document not found' }));
          }
          insertRows('growth_document_events', [
            {
              document_id: id,
              event: 'download_authorized',
              actor: 'c4bc43b2-d5bd-448e-bac8-02f87df9dcc8',
              detail: 'Short-lived document access authorized',
            },
          ]);
          res.writeHead(200, { 'content-type': 'application/json' });
          return res.end('null');
        });
        return;
      }
      if (fn === 'enquiry_metrics') {
        const active = tables.enquiries.filter((r) => !r.deleted_at);
        const services = {};
        const budgets = {};
        const byDay = new Map();
        for (const row of active) {
          const service = row.payload?.service;
          if (service) services[service] = (services[service] ?? 0) + 1;
          const budget = row.payload?.budget;
          if (budget) budgets[budget] = (budgets[budget] ?? 0) + 1;
          const day = row.created_at.slice(0, 10);
          byDay.set(day, (byDay.get(day) ?? 0) + 1);
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(
          JSON.stringify({
            services,
            budgets,
            orders: {},
            days: [...byDay.entries()].map(([day, count]) => ({ day, count })),
            months: [],
          }),
        );
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ message: `function ${fn} does not exist` }));
    }

    // Supabase Storage — in-memory stand-in, private bucket only.
    if (path.startsWith('/storage/v1/object/')) {
      const rest = path.slice('/storage/v1/object/'.length);
      const sendJson = (status, body) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const signMatch = /^sign\/([^/]+)\/(.+)$/.exec(rest);
      if (req.method === 'POST' && signMatch) {
        const bucket = decodeURIComponent(signMatch[1]);
        const objectPath = decodeURIComponent(signMatch[2]);
        if (!storageObjects.has(`${bucket}/${objectPath}`))
          return sendJson(404, { message: 'Object not found' });
        const token = `mock-token-${tableSeq.storageTokens.value++}`;
        return sendJson(200, { signedURL: `/object/sign/${bucket}/${objectPath}?token=${token}` });
      }
      const segments = rest.split('/').map((part) => decodeURIComponent(part));
      const bucket = segments.shift();
      const objectPath = segments.join('/');
      const key = `${bucket}/${objectPath}`;
      if (req.method === 'POST') {
        const contentType = String(req.headers['content-type'] ?? 'application/octet-stream');
        let size = 0;
        req.on('data', (chunk) => (size += chunk.length));
        req.on('end', () => {
          storageObjects.set(key, { contentType, size, uploadedAt: nowIso() });
          sendJson(200, { Id: objectPath, Key: key });
        });
        return;
      }
      if (req.method === 'DELETE') {
        storageObjects.delete(key);
        return sendJson(200, { message: 'Deleted' });
      }
      if (req.method === 'GET') {
        const entry = storageObjects.get(key);
        if (!entry) return sendJson(404, { message: 'Object not found' });
        res.writeHead(200, { 'content-type': entry.contentType });
        return res.end('mock-object-bytes');
      }
      return sendJson(405, { message: 'method not allowed' });
    }

    if (path.startsWith('/rest/v1/')) {
      const handled = handleRest(req, res, url);
      if (handled !== false) return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ message: 'mock route not found' }));
  });

  return {
    server,
    tables,
    storageObjects,
    fault,
    setRequireOwnerToken(value) {
      requireOwnerToken = Boolean(value);
    },
    /**
     * Listen on a port and report which one was actually bound.
     *
     * Port 0 asks the OS for any free ephemeral port, and `server.address()` returns the
     * real one. That is the deterministic way to avoid a collision: the kernel allocates
     * atomically, so two concurrent runs cannot be handed the same port (the fixed-port
     * scheme made that a certainty rather than a possibility on a shared CI runner).
     */
    listen(port = 0) {
      return new Promise((resolve, reject) => {
        const onError = (err) => reject(err);
        server.once('error', onError);
        server.listen(port, '127.0.0.1', () => {
          server.removeListener('error', onError);
          const address = server.address();
          resolve({ port: address.port });
        });
      });
    },
    get port() {
      const address = server.address();
      return address && typeof address === 'object' ? address.port : null;
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
