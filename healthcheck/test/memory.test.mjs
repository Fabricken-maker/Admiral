import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSofiaMemory, memoryVerdict, parseOpenclawJson } from '../src/agents/jobs-memory.js';

const healthy = (over = {}) => [{
  agentId: 'main',
  status: { files: 1, chunks: 1, dirty: false, fts: { enabled: true, available: true }, ...over.status },
  scan: { totalFiles: 1, issues: [], ...over.scan },
}];

const ctx = (over = {}) => ({ dryRun: false, config: { sofia: { container: 'openclaw-test', agent: 'main', probe: 'KONTROLLORD' } }, ...over });

// Låtsas-exec: svarar per kommando och loggar anropen.
function fakeExec(responses) {
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push(args.slice(6).join(' '));
    const sub = args[6];
    const r = typeof responses[sub] === 'function' ? responses[sub]() : responses[sub];
    if (r instanceof Error) throw r;
    return { stdout: typeof r === 'string' ? r : JSON.stringify(r) };
  };
  return { exec, calls };
}

test('JSON hittas även efter OpenClaws varningsrader', () => {
  const out = '[state-migrations] varning\n│ text │\n[\n  {"agentId":"main"}\n]';
  assert.deepEqual(parseOpenclawJson(out), [{ agentId: 'main' }]);
});

test('friskt index och sökträff ger två godkända kontroller', async () => {
  const { exec, calls } = fakeExec({ status: healthy(), search: { results: [{ path: 'MEMORY.md' }] } });
  const r = await checkSofiaMemory(ctx(), { exec });
  assert.deepEqual(r.map((x) => [x.id, x.ok]), [['jobs.sofia-minne index', true], ['jobs.sofia-minne sökbart', true]]);
  assert.deepEqual(calls, ['status --json --agent main', 'search --json --max-results 3 --query KONTROLLORD --agent main']);
});

test('index som ligger efter omindexeras och verifieras', async () => {
  let indexed = false;
  const { exec, calls } = fakeExec({
    status: () => (indexed ? healthy() : healthy({ status: { dirty: true } })),
    index: () => { indexed = true; return 'ok'; },
    search: { results: [{}] },
  });
  const [r] = await checkSofiaMemory(ctx(), { exec });
  assert.equal(r.ok, false);
  assert.equal(r.action.ok, true);
  assert.equal(r.human, false);
  assert.ok(calls.includes('index --agent main'));
  assert.deepEqual(await r.recheck(), { ok: true, files: 1, chunks: 1 });
});

test('färre indexerade filer än minnesfiler räknas som efterslap', () => {
  const v = memoryVerdict(healthy({ status: { files: 1 }, scan: { totalFiles: 3 } }));
  assert.equal(v.reindex, true);
  assert.match(v.cause, /täcker 1 av 3 minnesfiler/);
});

test('torrkörning omindexerar inte', async () => {
  const { exec, calls } = fakeExec({ status: healthy({ status: { dirty: true } }), search: { results: [{}] } });
  const [r] = await checkSofiaMemory(ctx({ dryRun: true }), { exec });
  assert.equal(r.action.skipped, 'torrkörning');
  assert.equal(r.human, true);
  assert.ok(!calls.includes('index --agent main'));
});

test('fel som inte kan omindexeras bort kräver människa', async () => {
  for (const [status, cause] of [
    [healthy({ status: { fts: { available: false } } }), /Textsökningen/],
    [healthy({ scan: { totalFiles: 0 }, status: { files: 0 } }), /inga minnesfiler/],
    [healthy({ scan: { issues: [{ message: 'låst fil' }] } }), /låst fil/],
    [new Error('No such container: openclaw-test'), /svarar inte: No such container/],
  ]) {
    const { exec, calls } = fakeExec({ status, search: { results: [{}] } });
    const [r] = await checkSofiaMemory(ctx(), { exec });
    assert.equal(r.ok, false);
    assert.equal(r.human, true);
    assert.match(r.cause, cause);
    assert.ok(!calls.includes('index --agent main'));
  }
});

test('ingen sökträff på kontrollordet fångas utan att innehåll hamnar i orsaken', async () => {
  const { exec } = fakeExec({ status: healthy(), search: { results: [] } });
  const r = await checkSofiaMemory(ctx(), { exec });
  const s = r.find((x) => x.id === 'jobs.sofia-minne sökbart');
  assert.equal(s.ok, false);
  assert.doesNotMatch(s.cause, /KONTROLLORD/);
});

test('utan SOFIA_CONTAINER hoppas kontrollen över', async () => {
  const r = await checkSofiaMemory({ config: { sofia: { container: null } } });
  assert.equal(r.skipped, true);
});
