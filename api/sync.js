// Shared family storage: a Vercel function in front of Upstash Redis.
// Needs FAMILY_CODE (8+ characters) and the variables the Upstash integration adds.
const { createHash, timingSafeEqual } = require('crypto');
const COLLS = ['members', 'progress', 'events'];
const MAX = 300000, TRIES = 20, WINDOW = 900;
const envEnd = (...ends) => { for (const e of ends) for (const k in process.env) if (k.endsWith(e) && process.env[k]) return process.env[k]; return ''; };
const clean = s => String(s ?? '').trim().toLowerCase();
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

async function redis(cmds) {
  const r = await fetch(envEnd('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL').replace(/\/$/, '') + '/pipeline', {
    method: 'POST', headers: { Authorization: 'Bearer ' + envEnd('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'), 'Content-Type': 'application/json' }, body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('storage ' + r.status);
  const out = await r.json();
  const bad = out.find(x => x.error); if (bad) throw new Error('storage: ' + bad.error);
  return out.map(x => x.result);
}
const hash = flat => { const o = {}; for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = JSON.parse(flat[i + 1]); return o; };

module.exports = async (req, res) => {
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  const code = clean(process.env.FAMILY_CODE);
  const missing = [];
  if (code.length < 8) missing.push('FAMILY_CODE');
  if (!envEnd('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL') || !envEnd('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN')) missing.push('storage');
  if (missing.length) return send(503, { error: 'not-configured', missing });
  if (req.method === 'GET') return send(200, { ready: true });
  if (req.method !== 'POST') return send(405, { error: 'method' });
  let b; try { b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { b = null; }
  if (!b || typeof b !== 'object') return send(400, { error: 'body' });
  try {
    const fk = 'esfam:fail:' + (req.headers['x-real-ip'] || 'unknown');
    const [fails] = await redis([['GET', fk]]);
    if (+fails >= TRIES) return send(429, { error: 'too-many-tries' });
    if (!same(clean(b.code), code)) { await redis([['INCR', fk], ['EXPIRE', fk, WINDOW]]); return send(401, { error: 'code' }); }
    if (b.op === 'all') { const r = await redis(COLLS.map(c => ['HGETALL', 'esfam:' + c])); return send(200, Object.fromEntries(COLLS.map((c, i) => [c, hash(r[i])]))); }
    if (!COLLS.includes(b.coll) || !/^[\w-]{1,40}$/.test(b.id || '')) return send(400, { error: 'path' });
    const key = 'esfam:' + b.coll;
    if (b.op === 'get') { const [v] = await redis([['HGET', key, b.id]]); return send(200, { data: v ? JSON.parse(v) : null }); }
    if (b.op === 'del') { await redis([['HDEL', key, b.id]]); return send(200, { ok: true }); }
    if (b.op === 'set') {
      const v = JSON.stringify(b.data);
      if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data) || v.length > MAX) return send(400, { error: 'data' });
      await redis([['HSET', key, b.id, v]]); return send(200, { ok: true });
    }
    return send(400, { error: 'op' });
  } catch (e) { console.error(e.message); return send(502, { error: 'storage' }); }
};
