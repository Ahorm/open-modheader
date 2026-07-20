import { describe, expect, it } from 'vitest';
import { parseCopiedRequest } from '@rules/request-importer';

describe('parseCopiedRequest', () => {
  it('parses Chrome cURL', () => {
    expect(parseCopiedRequest("curl 'https://example.com/api' -X POST -H 'X-Test: yes' --data-raw '{\"a\":1}'")).toMatchObject({
      url: 'https://example.com/api', method: 'POST', headers: [{ name: 'X-Test', value: 'yes' }], body: '{"a":1}',
    });
  });

  it('parses browser fetch', () => {
    expect(parseCopiedRequest('fetch("https://example.com/api", {"headers":{"accept":"application/json"},"body":"{\\"hello\\":\\"world\\"}","method":"PUT"});')).toMatchObject({
      method: 'PUT', headers: [{ name: 'accept', value: 'application/json' }], body: '{"hello":"world"}',
    });
  });

  it('parses fetch copied for Node.js', () => {
    expect(parseCopiedRequest("fetch('https://example.com/node', { headers: { 'x-node': 'yes' }, method: 'PATCH' });")).toMatchObject({
      url: 'https://example.com/node', method: 'PATCH', headers: [{ name: 'x-node', value: 'yes' }],
    });
  });

  it('parses PowerShell', () => {
    expect(parseCopiedRequest('Invoke-WebRequest -Uri "https://example.com/ps" -Method "POST" -Headers @{"X-Test"="yes"} -ContentType "application/json" -Body "hello"')).toMatchObject({
      method: 'POST', body: 'hello', headers: [{ name: 'X-Test', value: 'yes' }, { name: 'Content-Type', value: 'application/json' }],
    });
  });
});
