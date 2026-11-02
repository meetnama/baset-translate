const test = require('node:test');
const assert = require('node:assert/strict');
const { LiveTmsClient } = require('../server/src/tms/client');

function fixture(overrides = {}) {
  const initial = { preTranslateOnJobCreation: true, machineTranslation: true,
    translationMemory: true, translationMemoryThreshold: 0.98,
    setJobStatusCompleted: true, overwrite: false, ...overrides };
  const state = { settings: { ...initial }, calls: [], translations: 0, imports: 0 };
  const client = new LiveTmsClient({ baseUrl: 'https://example.invalid', token: 'test', authMode: 'apitoken' });
  client._request = async (method, apiPath, options = {}) => {
    state.calls.push({ method, apiPath, options });
    if (apiPath.endsWith('/preTranslateSettings')) {
      if (method === 'PUT') { state.settings = JSON.parse(options.body); return null; }
      return { ...state.settings };
    }
    if (method === 'POST' && apiPath.endsWith('/jobs')) {
      state.imports += 1;
      if (state.settings.preTranslateOnJobCreation) state.translations += 1;
      return { asyncRequest: { id: 'import-1' }, jobs: [{ uid: 'job-1' }] };
    }
    if (method === 'POST' && apiPath.endsWith('/preTranslate')) {
      state.translations += 1;
      return { asyncRequest: { id: 'translation-1' } };
    }
    throw new Error('Unexpected request: ' + method + ' ' + apiPath);
  };
  return { client, state, initial };
}

const upload = () => ({ projectUid: 'fresh-project', fileBuffer: Buffer.from('Synthetic file'),
  fileName: 'synthetic.pptx', targetLangs: ['ar'] });

test('upload followed by the application translation starts exactly one translation', async () => {
  const { client, state } = fixture();
  await client.createJob(upload());
  await client.preTranslate({ projectUid: 'fresh-project', jobParts: [{ uid: 'job-1' }], mtUid: 'agent-1', overwrite: true });
  assert.equal(state.translations, 1, 'template auto-translation must not run alongside the explicit translation');
  assert.equal(state.imports, 1);
});

test('automatic translation is disabled and verified before upload, preserving other settings', async () => {
  const { client, state, initial } = fixture();
  const input = upload();
  const result = await client.createJob(input);
  assert.deepEqual(state.calls.map(c => c.method), ['GET', 'PUT', 'GET', 'POST']);
  assert.deepEqual(state.settings, { ...initial, preTranslateOnJobCreation: false });
  assert.equal(initial.preTranslateOnJobCreation, true);
  assert.equal(state.calls[1].options.headers['Content-Type'], 'application/json');
  assert.equal(state.calls[3].options.body, input.fileBuffer);
  assert.equal(state.calls[3].options.headers['Content-Type'], 'application/octet-stream');
  assert.equal(result.asyncRequest.id, 'import-1');
});

test('a project with automatic translation already disabled needs no settings write', async () => {
  const { client, state } = fixture({ preTranslateOnJobCreation: false });
  await client.createJob(upload());
  assert.deepEqual(state.calls.map(c => c.method), ['GET', 'POST']);
  assert.equal(state.translations, 0);
});

test('an unreadable settings response stops before importing a file', async () => {
  const { client, state } = fixture();
  const original = client._request;
  client._request = async (method, apiPath, options) => {
    if (apiPath.endsWith('/preTranslateSettings')) throw new Error('Settings unavailable');
    return original(method, apiPath, options);
  };
  await assert.rejects(client.createJob(upload()), /Settings unavailable/);
  assert.equal(state.imports, 0);
});

for (const settings of [null, {}, { preTranslateOnJobCreation: 'true' }]) {
  test('unknown automatic-translation settings stop before importing: ' + JSON.stringify(settings), async () => {
    const { client, state } = fixture();
    const original = client._request;
    client._request = async (method, apiPath, options) => apiPath.endsWith('/preTranslateSettings')
      ? settings : original(method, apiPath, options);
    await assert.rejects(client.createJob(upload()), /verify automatic translation settings/i);
    assert.equal(state.imports, 0);
  });
}

test('a rejected settings update stops before importing a file', async () => {
  const { client, state } = fixture();
  const original = client._request;
  client._request = async (method, apiPath, options) => {
    if (method === 'PUT') throw new Error('Settings update rejected');
    return original(method, apiPath, options);
  };
  await assert.rejects(client.createJob(upload()), /Settings update rejected/);
  assert.equal(state.imports, 0);
});

test('an update that did not take effect stops before importing a file', async () => {
  const { client, state } = fixture();
  const original = client._request;
  client._request = async (method, apiPath, options) => {
    if (method === 'PUT') return null;
    return original(method, apiPath, options);
  };
  await assert.rejects(client.createJob(upload()), /disable automatic translation/i);
  assert.equal(state.imports, 0);
});
