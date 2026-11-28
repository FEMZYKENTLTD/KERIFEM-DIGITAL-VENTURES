import assert from 'node:assert/strict';
import { parseOsmExtract, isSocialSite } from '../lib/growth/osm-import';
const fixture = JSON.stringify({
  elements: [
    {
      type: 'node',
      id: 101,
      tags: {
        name: 'Example Builders',
        craft: 'builder',
        'addr:city': 'Austin',
        'addr:state': 'TX',
        email: 'office@example.com',
        phone: '555-1234',
      },
    },
    {
      type: 'way',
      id: 102,
      tags: { name: 'Example Law', office: 'lawyer', website: 'https://facebook.com/example' },
    },
    {
      type: 'node',
      id: 103,
      tags: { name: 'Has own site', amenity: 'clinic', website: 'https://example.com' },
    },
    { type: 'node', id: 104, tags: { name: 'Other', shop: 'bakery' } },
    {
      type: 'node',
      id: 105,
      tags: { name: 'Unsafe url', office: 'estate_agent', website: 'javascript:alert(1)' },
    },
    {
      type: 'node',
      id: 106,
      tags: { name: 'Bad email', healthcare: 'doctor', email: 'not-email' },
    },
  ],
});
const result = parseOsmExtract(fixture);
assert.equal(result.eligible, 4);
assert.equal(result.ignored, 2);
assert.equal(result.rows[0].email_source, 'https://www.openstreetmap.org/node/101');
assert.match(result.rows[0].notes, /does not|may exist/);
assert.equal(result.rows[1].website, 'https://facebook.com/example');
assert.equal(result.rows[2].website, '');
assert.equal(result.rows[3].email, '');
assert.equal(isSocialSite('https://facebook.com.evil.test/'), false);
assert.equal(isSocialSite('https://www.facebook.com/'), true);
assert.throws(() => parseOsmExtract('{"elements":[]}'));
assert.throws(() => parseOsmExtract('a'.repeat(1048577)));
const many = parseOsmExtract(
  JSON.stringify({
    elements: Array.from({ length: 101 }, (_, i) => ({
      type: 'node',
      id: i + 1,
      tags: { name: `Company ${i}`, office: 'lawyer' },
    })),
  }),
);
assert.equal(many.eligible, 101);
assert.equal(many.rows.length, 100);
console.log('OpenStreetMap extract import checks passed; no external requests made.');
