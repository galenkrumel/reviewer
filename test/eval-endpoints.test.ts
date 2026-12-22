import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkKeyEndpoints } from '../scripts/eval-run.ts';

const names = ['BRAINTRUST_APP_URL', 'BRAINTRUST_API_URL'];

test('unset, https and plain http to this machine are allowed', () => {
  checkKeyEndpoints({}, names);
  checkKeyEndpoints({ BRAINTRUST_APP_URL: 'https://www.braintrust.dev', BRAINTRUST_API_URL: 'http://localhost:8000' }, names);
  checkKeyEndpoints({ BRAINTRUST_API_URL: 'http://127.0.0.1:8000' }, names);
});

test('plain http elsewhere, or another scheme, throws and names the variable', () => {
  assert.throws(() => checkKeyEndpoints({ BRAINTRUST_API_URL: 'http://api.example.com' }, names), /BRAINTRUST_API_URL must be https/);
  assert.throws(() => checkKeyEndpoints({ BRAINTRUST_APP_URL: 'http://localhost.example.com' }, names), /BRAINTRUST_APP_URL/);
  assert.throws(() => checkKeyEndpoints({ BRAINTRUST_APP_URL: 'ftp://localhost' }, names), /BRAINTRUST_APP_URL/);
});
