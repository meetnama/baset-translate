const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LiveTmsClient } = require('../server/src/tms/client');

for (const status of ['COMPLETED', 'DELIVERED']) {
  test('status update sends requestedStatus to Phrase: ' + status, async () => {
    const client = new LiveTmsClient({});
    const calls = [], response = { jobs: [{ uid: 'job-1', status }] };
    client._request = async (...args) => { calls.push(args); return response; };
    const result = await client.setJobsStatus({ projectUid: 'project-1',
      jobParts: [{ uid: 'job-1' }, { uid: 'job-2' }], ...(status === 'COMPLETED' ? {} : { status }) });
    assert.equal(calls.length, 1, 'only a metadata update should be submitted');
    assert.equal(calls[0][0], 'POST');
    assert.equal(calls[0][1], '/api2/v1/projects/project-1/jobs/setStatus');
    assert.deepEqual(JSON.parse(calls[0][2].body), {
      jobs: [{ uid: 'job-1' }, { uid: 'job-2' }], requestedStatus: status,
    });
    assert.equal(result, response);
  });
}

test('Phrase status-update errors are returned to the caller instead of hidden', async () => {
  const client = new LiveTmsClient({});
  const error = Object.assign(new Error('Status update rejected'), { status: 400 });
  client._request = async () => { throw error; };
  await assert.rejects(client.setJobsStatus({ projectUid: 'project-1', jobParts: [{ uid: 'job-1' }] }), e => e === error);
});

test('a metadata status failure is logged without blocking an already translated download', async t => {
  const config = require('../server/src/config');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lingotrust-status-test-'));
  config.dataDir = temp;
  config.runsDir = path.join(temp, 'runs');
  config.hosted = false;
  config.auth.adminUser = '';
  config.auth.adminPassword = '';
  config.auth.users = '';
  const translated = Buffer.from('سيعقد الاجتماع يوم الاثنين.');
  const provider = {
    createProject: async () => ({ uid: 'status-test-project' }),
    createJob: async () => ({ jobs: [{ uid: 'status-test-job' }] }),
    listProjectJobs: async () => [{ uid: 'status-test-job', targetLang: 'ar', status: 'NEW' }],
    setProjectMtEngine: async () => {},
    preTranslate: async () => ({}),
    downloadTarget: async () => ({ buffer: translated, fileName: 'input.txt' }),
    setJobsStatus: async () => { throw new Error('Status update rejected'); },
  };
  const module = require('../server/src/tms');
  t.mock.method(module, 'createTmsClient', () => provider);
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => { warnings.push(args.join(' ')); });
  const pipeline = require('../server/src/services/pipeline');
  const input = path.join(temp, 'input.txt');
  fs.writeFileSync(input, 'The meeting will be held on Monday.');
  try {
    const initial = await pipeline.createRun({ files: [{ path: input, originalname: 'input.txt', size: 38 }],
      sourceLang: 'en', targetLangs: ['ar'], setupId: 'premium-ai' });
    let run;
    for (let i = 0; i < 100; i++) {
      run = pipeline.getRunInternal(initial.id);
      if (['completed', 'failed'].includes(run.status)) break;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(run.status, 'completed');
    assert.equal(run.files[0].status, 'ready');
    assert.deepEqual(fs.readFileSync(run.files[0].downloadPath), translated);
    assert.ok(warnings.some(s => s.includes('status-test-project') && s.includes('Status update rejected')));
  } finally {
    assert.equal(path.dirname(path.resolve(temp)), path.resolve(os.tmpdir()));
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
