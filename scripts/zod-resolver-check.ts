import assert from 'node:assert/strict';
import { zodResolver } from '@hookform/resolvers/zod';
import { schema } from '../lib/enquiry';
import { SERVICE_OPTIONS } from '../lib/content';

async function main() {
  const resolve = zodResolver(schema);
  const options = { fields: {}, shouldUseNativeValidation: false };
  const valid = {
    name: ' Test Person ',
    email: 'test@example.com',
    phone: '+2348000000000',
    country: 'Nigeria',
    timeline: 'Flexible',
    service: SERVICE_OPTIONS[0],
    message: 'This is a synthetic project enquiry.',
    contactMethod: 'Email',
    botcheck: '',
  };
  const accepted = await resolve(valid, undefined, options);
  assert.deepEqual(accepted.errors, {});
  assert.equal(accepted.values.name, 'Test Person');
  const rejected = await resolve({ ...valid, email: 'invalid', message: '' }, undefined, options);
  assert.equal(rejected.values && Object.keys(rejected.values).length, 0);
  assert.ok(rejected.errors.email?.message);
  assert.ok(rejected.errors.message?.message);
  const honeypot = await resolve({ ...valid, botcheck: 'spam' }, undefined, options);
  assert.ok(honeypot.errors.botcheck);
  console.log('Contact Zod resolver valid, invalid and honeypot checks passed.');
}
void main();
