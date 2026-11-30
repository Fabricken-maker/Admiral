// Sofias minne (OpenClaws inbyggda minnesindex i containern på VPS:en).
// Kontrollerar att indexet svarar, täcker alla minnesfiler, inte ligger efter
// filerna ("dirty"), har textsökning och — om SOFIA_MEMORY_PROBE är satt — att
// sökordet går att hitta. Sökträffarnas innehåll läses aldrig in i rapporten.
// Tillåten reparation: omindexering (`openclaw memory index`) när indexet ligger efter.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pass, fail, skip } from '../lib/result.js';

const A = 'jobs';
const run$ = promisify(execFile);

// OpenClaw skriver ibland varningar före JSON-svaret; leta upp där JSON börjar.
export function parseOpenclawJson(stdout) {
  const text = String(stdout);
  for (const m of text.matchAll(/^\s*[[{]/gm)) {
    try { return JSON.parse(text.slice(m.index)); } catch { /* varningsrad som råkar börja med [ */ }
  }
  throw new Error('OpenClaw svarade utan JSON');
}

export function memoryVerdict(status) {
  const entry = Array.isArray(status) ? status[0] : status;
  const s = entry?.status;
  if (!s) return { ok: false, human: true, cause: 'Sofias minnesindex returnerade ingen status' };
  const total = entry.scan?.totalFiles ?? null;
  const issues = entry.scan?.issues || [];
  if (issues.length) return { ok: false, human: true, cause: `Sofias minnesindex rapporterar problem: ${issues.map((i) => i.message || i.code || String(i)).slice(0, 3).join('; ')}` };
  if (!s.fts?.available) return { ok: false, human: true, cause: 'Textsökningen i Sofias minne är inte tillgänglig' };
  if (total === 0) return { ok: false, human: true, cause: 'Sofias minne innehåller inga minnesfiler' };
  if (total !== null && s.files !== total) return { ok: false, human: false, reindex: true, cause: `Sofias minnesindex täcker ${s.files} av ${total} minnesfiler` };
  if (s.dirty) return { ok: false, human: false, reindex: true, cause: 'Sofias minnesindex ligger efter minnesfilerna (ändringar ej indexerade)' };
  return { ok: true, files: s.files, chunks: s.chunks };
}

export async function checkSofiaMemory(ctx, { exec = run$ } = {}) {
  const { container, agent, probe } = ctx.config.sofia || {};
  if (!container) return skip(A, 'jobs.sofia-minne', 'SOFIA_CONTAINER saknas i modulens konfiguration');
  const where = `OpenClaw-containern ${container} (agent ${agent}, minnesindex)`;
  const openclaw = (args, timeout = 90_000) => exec('docker', ['exec', '-u', 'node', container, 'openclaw', 'memory', ...args, '--agent', agent], { timeout, maxBuffer: 4 * 1024 * 1024 });

  const status = async () => {
    try {
      const { stdout } = await openclaw(['status', '--json']);
      return memoryVerdict(parseOpenclawJson(stdout));
    } catch (e) {
      return { ok: false, human: true, cause: `Sofias minnesindex svarar inte: ${String(e.message).split('\n')[0].slice(0, 200)}` };
    }
  };

  const out = [];
  const id = 'jobs.sofia-minne index';
  const v = await status();
  if (v.ok) out.push(pass(A, id));
  else {
    const result = fail(A, id, v.cause, { where, human: v.human, recheck: status });
    if (v.reindex) {
      const action = { kind: 'reindex', description: `Omindexerade Sofias minne (agent ${agent})`, before: { orsak: v.cause } };
      if (ctx.dryRun) result.action = { ...action, ok: false, skipped: 'torrkörning' };
      else {
        try {
          await openclaw(['index'], 180_000);
          result.action = { ...action, ok: true };
        } catch (e) {
          result.action = { ...action, ok: false, error: String(e.message).split('\n')[0].slice(0, 200) };
        }
      }
      result.human = !result.action.ok;
    }
    out.push(result);
  }

  if (probe) {
    const sid = 'jobs.sofia-minne sökbart';
    const search = async () => {
      try {
        const { stdout } = await openclaw(['search', '--json', '--max-results', '3', '--query', probe]);
        const d = parseOpenclawJson(stdout);
        const hits = (Array.isArray(d) ? d : d.results || []).length;
        return hits > 0 ? { ok: true } : { ok: false, cause: 'Sökning i Sofias minne hittar inte kontrollordet (SOFIA_MEMORY_PROBE)' };
      } catch (e) {
        return { ok: false, cause: `Sökning i Sofias minne misslyckades: ${String(e.message).split('\n')[0].slice(0, 200)}` };
      }
    };
    const r = await search();
    out.push(r.ok ? pass(A, sid) : fail(A, sid, r.cause, { where, recheck: search }));
  }
  return out;
}
