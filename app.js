{
// ---------- נתונים ועזרים ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const p2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const today = () => ymd(new Date());
const DAY = 86400000;
const dnum = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY);
const fromDnum = n => { const d = new Date(n * DAY); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); };
const MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
const fmtDate = s => +s.slice(8, 10) + ' ב' + MONTHS[+s.slice(5, 7) - 1];
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a, n) => shuffle(a).slice(0, n);

const V = window.VOCAB.map(r => ({ id: r[0], es: r[1], he: r[2], n: r[3], t: r[4], lid: r[0].split('-')[0] }));
const VBY = Object.fromEntries(V.map(w => [w.id, w]));
const L = window.LESSONS;
const LBY = Object.fromEntries(L.map(l => [l.id, l]));
const lessonWords = lid => V.filter(w => w.lid === lid);
const START = '2026-12-19';
const COLORS = ['#c60b1e', '#e07b00', '#1f7a4d', '#2a5bd7', '#8a3ffc', '#b8256f', '#00838f'];
const ROLES = { adult: 'מבוגר/ת', teen: 'נוער', kid: 'ילד/ה' };
const INTERVALS = [0, 1, 3, 7, 14, 30, 60];

// ---------- אחסון: מסד נתונים משותף, ובהיעדרו – המכשיר ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem('esfam.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('esfam.' + k, JSON.stringify(v)); } catch {} }
};
const S = { db: null, dbState: 'wait', members: LS.get('members', []), meId: LS.get('me', null), prog: null, events: LS.get('events', []), all: {}, quiz: null, dictQ: '', dictF: 'all', dictN: 60, lessonTab: 'words', flash: null };
const me = () => S.members.find(m => m.id === S.meId) || null;
const isKid = () => me()?.role === 'kid';
// בלי כתיבה, דגש על שמיעה: ברירת מחדל לילדים (ניר) ולנבו; אפשר לשנות בפרופיל
const listenOnly = () => { const m = me(); return m ? (m.listen ?? (m.role === 'kid' || m.id === 'nevo')) : false; };
const emptyProg = () => ({ w: {}, ls: {}, ex: {}, log: {}, dg: {}, u: 0 });

let saveT = null, saving = false, dirty = false;
function save() { dirty = true; S.prog.u = Date.now(); LS.set('prog.' + S.meId, S.prog); clearTimeout(saveT); saveT = setTimeout(flush, 1200); }
// מיזוג התקדמות משני מכשירים: לכל מילה נשמר המצב עם יותר תשובות, ולכל שיעור הציון הגבוה
function mergeProg(a, b) {
  if (!a || !b) return a || b;
  const [n, o] = (a.u || 0) >= (b.u || 0) ? [a, b] : [b, a], out = { ...o, ...n, u: n.u || 0 };
  const each = (k, f) => { out[k] = { ...(o[k] || {}), ...(n[k] || {}) }; for (const id in o[k] || {}) if (n[k]?.[id]) out[k][id] = f(n[k][id], o[k][id]); };
  const best = (x, y) => ({ ...x, s: Math.max(x.s, y.s), d: x.d < y.d ? x.d : y.d });
  each('w', (x, y) => { const w = (y[2] + y[3] > x[2] + x[3] ? y : x).slice(); w[4] = x[4] || 0; return w; });
  each('ls', best); each('ex', best);
  each('log', (x, y) => y.a > x.a ? y : x);
  each('dg', (x, y) => { const d = { ...y, ...x }; for (const k in y) d[k] = Math.max(y[k], x[k] ?? 0); return d; });
  return out;
}
const canon = v => v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(canon) + ']' : '{' + Object.keys(v).sort().map(k => k + ':' + canon(v[k])) + '}') : JSON.stringify(v ?? null);
async function flush() {
  if (saving) { clearTimeout(saveT); saveT = setTimeout(flush, 600); return; }
  if (!S.db || !dirty || !S.meId || !S.prog) return;
  saving = true; dirty = false;
  const id = S.meId; let p = S.prog;
  try {
    const snap = await S.db.doc('progress/' + id).get();
    if (snap.exists) { if (S.meId === id && S.prog) p = S.prog; p = mergeProg(p, JSON.parse(JSON.stringify(snap.data()))); if (S.meId === id) S.prog = p; LS.set('prog.' + id, p); }
    await S.db.doc('progress/' + id).set(p); S.all[id] = p;
  } catch (e) { dirty = true; }
  saving = false;
  if (dirty) { clearTimeout(saveT); saveT = setTimeout(flush, 10000); }
}
async function loadProg(id) {
  S.prog = LS.get('prog.' + id, null) || emptyProg();
  if (S.db) {
    try {
      const snap = await S.db.doc('progress/' + id).get();
      if (S.meId !== id) return;
      const d = snap.exists ? JSON.parse(JSON.stringify(snap.data())) : null;
      S.prog = mergeProg(S.prog, d);
      for (const k of ['w', 'ls', 'ex', 'log', 'dg']) S.prog[k] ||= {};
      LS.set('prog.' + id, S.prog);
      if (S.prog.u && canon(S.prog) !== canon(d)) { dirty = true; flush(); }
    } catch {}
  }
}
async function saveMember(m) {
  m.u = Date.now();
  const i = S.members.findIndex(x => x.id === m.id);
  if (i >= 0) S.members[i] = m; else S.members.push(m);
  LS.set('members', S.members);
  if (S.db) { try { const { id, ...rest } = m; await S.db.doc('members/' + id).set(rest); } catch {} }
}
async function loadAll() {
  if (CL.code) { if (Date.now() - CL.last > 20000) await cloudSync(); if (S.prog && S.meId) S.all[S.meId] = S.prog; return; }
  if (!S.db) { for (const m of S.members) S.all[m.id] = LS.get('prog.' + m.id, null); return; }
  try { const snap = await S.db.collection('progress').get(); for (const d of snap.docs) S.all[d.id ?? d.ref?.id] = d.data(); } catch {}
  if (S.prog) S.all[S.meId] = S.prog;
}
const FAMILY = [['adi','עדי','adult'],['uri','אורי','adult'],['nadav','נדב','teen'],['nevo','נבו','teen'],['nir','ניר','kid'],['rotem','רותם','adult']];
const FAM_EXTRA = { adi: { nameEs: 'Adi', gender: 'f' }, uri: { nameEs: 'Uri' }, nadav: { nameEs: 'Nadav', age: 15 }, nevo: { nameEs: 'Nevo', age: 13 }, nir: { nameEs: 'Nir', age: 7 }, rotem: { nameEs: 'Rotem' } };
function goLocal() {
  S.dbState = 'local';
  if (!S.members.length) { S.members = FAMILY.map(([id, name, role], i) => ({ id, name, role, birthday: '', order: i + 1, start: START, ...FAM_EXTRA[id], ...(id === 'rotem' ? { goal1: '2027-09-30', goal2: '2028-03-31' } : {}) })); LS.set('members', S.members); }
}
// ---------- שמירה משותפת ב-Vercel (api/sync.js), עם קוד משפחתי ----------
const CL = { code: LS.get('code', ''), ready: false, last: 0, busy: null };
async function cloudCall(body, code = CL.code) {
  const r = await fetch('api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, code }) });
  if (!r.ok) throw Object.assign(new Error('sync ' + r.status), { status: r.status });
  return r.json();
}
const cloudDb = {
  doc(path) {
    const [coll, id] = path.split('/');
    return {
      async get() { const { data } = await cloudCall({ op: 'get', coll, id }); return { exists: !!data, data: () => data }; },
      set: data => cloudCall({ op: 'set', coll, id, data }),
      delete: () => cloudCall({ op: 'del', coll, id })
    };
  }
};
// בחיבור הראשון של טלפון: פרטים שמולאו בו נכנסים רק במקום שבו בענן יש ערך ריק או ברירת מחדל
function fillMember(c, l) {
  const f = FAMILY.find(x => x[0] === l.id), def = f ? { name: f[1], role: f[2], start: START, ...FAM_EXTRA[l.id], ...(l.id === 'rotem' ? { goal1: '2027-09-30', goal2: '2028-03-31' } : {}) } : {};
  const out = { ...c };
  for (const k in l) { const blank = v => v == null || v === '' || v === def[k]; if (k !== 'u' && !blank(l[k]) && blank(c[k])) out[k] = l[k]; }
  return out;
}
function cloudSync() { return CL.busy ||= doSync().finally(() => { CL.busy = null; }); }
async function doSync() {
  let r;
  try { r = await cloudCall({ op: 'all' }); } catch (e) { if (e.status === 401) cloudOff('הקוד המשפחתי השתנה. הזינו את הקוד החדש.'); return false; }
  CL.last = Date.now();
  const first = !LS.get('linked', false), up = []; let failed = false;
  const put = (path, data) => up.push(cloudDb.doc(path).set(data).catch(() => { failed = true; }));
  const ms = {}; for (const id in r.members) ms[id] = { ...r.members[id], id };
  for (const l of S.members) {
    const c = ms[l.id], m = !c ? l : (l.u || 0) > (c.u || 0) ? (first ? fillMember(l, c) : l) : first ? fillMember(c, l) : c;
    if (canon(m) !== canon(c)) { const { id, ...rest } = m; put('members/' + id, rest); }
    ms[l.id] = m;
  }
  S.members = Object.values(ms).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(b.name)); LS.set('members', S.members);
  const evs = {}; for (const id in r.events) evs[id] = { ...r.events[id], id };
  for (const e of S.events) if (!evs[e.id] && (first || e.pend)) { const { id, pend, ...rest } = e; evs[id] = { ...rest, id }; up.push(cloudDb.doc('events/' + id).set(rest).catch(() => { failed = true; evs[id].pend = 1; })); }
  for (const m of S.members) {
    const mine = m.id === S.meId && S.prog, l = mine ? S.prog : LS.get('prog.' + m.id, null), c = r.progress[m.id] || null;
    const p = mergeProg(l?.u ? l : null, c); if (!p) continue;
    for (const k of ['w', 'ls', 'ex', 'log', 'dg']) p[k] ||= {};
    if (mine) S.prog = p; S.all[m.id] = p; if (l) LS.set('prog.' + m.id, p);
    if (canon(p) !== canon(c)) put('progress/' + m.id, p);
  }
  S.events = Object.values(evs);
  await Promise.all(up);
  LS.set('events', S.events);
  if (!failed) LS.set('linked', true);
  return true;
}
function cloudOn() { S.db = cloudDb; S.dbState = 'on'; }
function cloudOff(msg) { CL.code = ''; CL.ready = true; CL.msg = msg || ''; LS.set('code', ''); LS.set('linked', false); S.db = null; S.dbState = 'local'; route(); }
const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
const cloudRefresh = () => { if (CL.code && Date.now() - CL.last > 20000) cloudSync().then(ok => { if (ok && !typing()) softRender(); }); };
function initCloud() {
  if (!/^http/.test(location.protocol)) return;
  addEventListener('online', cloudRefresh);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cloudRefresh(); else if (dirty) { clearTimeout(saveT); flush(); } });
  if (CL.code) { cloudOn(); cloudRefresh(); return; }
  fetch('api/sync').then(r => r.ok ? r.json() : null).then(j => { if (j?.ready) { CL.ready = true; if (!typing()) softRender(); } }).catch(() => {});
}
const linkCard = () => S.dbState === 'local' && CL.ready ? `<div class="card"><h3>חיבור למשפחה</h3><p class="small mute" style="margin-top:0">הזינו את הקוד המשפחתי פעם אחת בטלפון הזה, וההתקדמות של כולם תופיע כאן. מה שכבר למדתם נשמר.</p>
  <form id="linkf"><label class="f" for="fcode">קוד משפחתי</label><input class="t ltr" id="fcode" required autocomplete="off" autocapitalize="off" spellcheck="false">
  <p class="small" id="linkmsg" role="status" style="color:var(--redd)">${esc(CL.msg || '')}</p><button class="btn w">חיבור</button></form></div>` : '';

function initDb() {
  const timer = setTimeout(() => { if (S.dbState === 'wait') { goLocal(); route(); } }, 10000);
  const c = window.claude;
  if (!c?.use) { clearTimeout(timer); goLocal(); initCloud(); return; }
  c.use('db').then(db => {
    clearTimeout(timer);
    if (!db) { goLocal(); route(); return; }
    S.db = db; S.dbState = 'on';
    db.collection('members').onSnapshot(snap => {
      if (snap.metadata?.fromCache && !snap.docs.length) return;
      S.members = snap.docs.map(d => ({ id: d.id ?? d.ref?.id, ...d.data() })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(b.name));
      LS.set('members', S.members);
      if (S.meId && !S.prog) loadProg(S.meId).then(route); else softRender();
    }, () => {});
    db.collection('events').onSnapshot(snap => {
      S.events = snap.docs.map(d => ({ id: d.id ?? d.ref?.id, ...d.data() }));
      LS.set('events', S.events);
      if (curView() === 'events' || curView() === 'home') softRender();
    }, () => {});
    if (S.meId) loadProg(S.meId).then(route);
  }).catch(() => { clearTimeout(timer); goLocal(); route(); });
}
function softRender() { const v = curView(); if (!['quiz', 'lesson', 'dict', 'profile', 'who'].includes(v)) route(); }

// ---------- הגייה ----------
let ttsNS = null, esVoices = [];
const VS = Object.assign({ a: '', b: '', rate: .85, ta: 'airy', tb: 'rounded' }, LS.get('voice', {}));
const NOVELTY = /eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|kathy|fred|ralph/i;
const goodV = v => /enhanced|premium|mejorad|neural|natural/i.test(v.name) ? 0 : /m[oó]nica|jorge|paulina|juan|marisol|diego|carlos|google|helena|laura|pablo|elvira|alvaro|lucia/i.test(v.name) ? 1 : NOVELTY.test(v.name) ? 3 : 2;
function pickVoice() { try { const vs = speechSynthesis.getVoices().filter(v => /^es/i.test(v.lang)); esVoices = vs.sort((x, y) => ((goodV(x) > 2) - (goodV(y) > 2)) || (/es[-_]ES/i.test(y.lang) - /es[-_]ES/i.test(x.lang)) || goodV(x) - goodV(y)); fillVoiceSel(); } catch {} }
function voiceFor(v) {
  const want = v ? VS.b : VS.a, found = esVoices.find(x => x.voiceURI === want);
  if (found) return found;
  if (!v) return esVoices[0];
  const a = voiceFor(0), ok = x => x !== a && goodV(x) <= 2; return esVoices.find(x => ok(x) && x.lang === a?.lang) || esVoices.find(ok) || a;
}
if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
window.claude?.use?.('tts').then(t => { ttsNS = t; }).catch(() => {});
const sleep = ms => new Promise(r => setTimeout(r, ms));
// o.v: 0/1 – קול הדובר; מחזיר הבטחה שמסתיימת כשהמשפט נגמר
// מצב ההשמעה האחרונה, לבדיקת שמע
const SND = { started: 0, err: '', unlocked: false };
// באייפון הדיבור נפתח רק אחרי נגיעה ראשונה: משמיעים משפט ריק בנגיעה הראשונה
function unlockSpeech() {
  if (SND.unlocked || !window.speechSynthesis) return; SND.unlocked = true;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'es-ES'; speechSynthesis.speak(u); } catch {}
}
['touchend', 'pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, unlockSpeech, { capture: true, passive: true }));
// צורות זכר/נקבה: מקריאים רק את הצורה הראשונה (Profesor/a → Profesor). מילים נרדפות (La comida / el almuerzo) נקראות במלואן
function firstForm(text) {
  const t = String(text).replace(/([a-záéíóúñü])(?:\/(?:as|os|a|o))+(?![a-záéíóúñü])/gi, '$1').replace(/\b(un|el|los|unos)\s*\/\s*(una|la|las|unas)(?=\s)(?=[^\/]*$)/i, '$1');
  const p = t.split(/\s*\/\s*/); if (p.length !== 2) return t;
  const [a, b] = p.map(x => stripArt(norm(x)));
  let n = 0; while (n < a.length && a[n] === b[n]) n++;
  return n >= 2 && /(a|as|triz)$/.test(b) ? p[0] : t;
}
function say(text, o = {}) {
  const t = firstForm(text).replace(/\([^)]*\)/g, '').replace(/\.\.\.|…/g, '').replace(/\s*\/\s*/g, ', ');
  unlockSpeech();
  return new Promise(res => {
    let fin = 0; const done = () => { if (!fin) { fin = 1; res(); } };
    const speakWith = (voice, retry) => {
      try {
        const ss = speechSynthesis;
        if (ss.speaking || ss.pending) ss.cancel();
        if (ss.paused) ss.resume();
        const u = new SpeechSynthesisUtterance(t);
        if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'es-ES';
        u.rate = VS.rate; u.volume = 1;
        let began = 0;
        u.onstart = () => { began = 1; SND.started++; SND.err = ''; };
        const t1 = Date.now();
        u.onend = () => { if (!began && !retry && Date.now() - t1 < 400) { SND.err ||= 'ended-silently'; speakWith(null, true); } else { if (!began) SND.err ||= 'ended-silently'; done(); } };
        u.onerror = e => { SND.err = e.error || 'error'; if (!began && !retry && e.error !== 'interrupted' && e.error !== 'canceled') speakWith(null, true); else done(); };
        // אם הקול שנבחר לא מתחיל לדבר (קורה ב-Safari), מנסים שוב עם קול ברירת המחדל
        if (!retry) setTimeout(() => { if (!began && !fin && !S.paused) { SND.err ||= 'no-start'; speakWith(null, true); } }, 2500);
        setTimeout(done, 4000 + t.length * 130);
        ss.speak(u); return true;
      } catch (e) { SND.err = String(e); return false; }
    };
    if (window.speechSynthesis && esVoices.length) { if (speakWith(voiceFor(o.v ? 1 : 0))) return; }
    if (ttsNS) { ttsNS.speak(t, { language: 'es', rate: Math.max(.7, VS.rate + .05), voice: o.v ? VS.tb : VS.ta }).then(() => { SND.started++; done(); }, e => { SND.err = String(e); done(); }); return; }
    if (window.speechSynthesis && speakWith(null)) return;
    SND.err = 'no-speech'; done();
  });
}
async function soundCheck() {
  const out = $('#sndres'); if (!out) return;
  out.innerHTML = 'בודק… אמור להישמע "Hola, ¿qué tal?"';
  const before = SND.started; SND.err = '';
  await say('Hola, ¿qué tal?');
  const ok = SND.started > before, has = !!window.speechSynthesis;
  const tips = ['באייפון: לבדוק שמתג השקט בצד הטלפון לא דלוק (פס כתום). במצב שקט Safari לא משמיע דיבור.', 'להגביר את הווליום בזמן ההשמעה, ולבדוק שלא מחוברות אוזניות בלוטות\' אחרות.', 'לסגור את Safari לגמרי, לפתוח שוב, ולגעת במסך לפני ההשמעה.'];
  out.innerHTML = ok ? `<b style="color:var(--ok)">הטלפון התחיל להשמיע.</b> אם בכל זאת לא שמעתם כלום, הבעיה בהגדרות השמע של הטלפון:<ul>${tips.map(x => `<li>${x}</li>`).join('')}</ul>`
    : `<b style="color:var(--redd)">הטלפון לא השמיע.</b><ul>${tips.map(x => `<li>${x}</li>`).join('')}</ul>`;
  out.innerHTML += `<div class="mute">פרטים: דיבור ${has ? 'נתמך' : 'לא נתמך'} · קולות ספרדיים: ${esVoices.length} · קול: ${esc(voiceFor(0)?.name || 'ברירת מחדל')}${SND.err ? ' · שגיאה: ' + esc(SND.err) : ''}</div>`;
}
function fillVoiceSel() {
  const a = $('#va'), b = $('#vb'); if (!a || !b) return;
  let opts;
  if (esVoices.length) opts = esVoices.map(v => [v.voiceURI, `${v.name} · ${v.lang}${goodV(v) === 0 ? ' ★' : ''}`]);
  else if (ttsNS) opts = [['buttery', 'Buttery'], ['airy', 'Airy'], ['glassy', 'Glassy'], ['rounded', 'Rounded']];
  else { a.innerHTML = b.innerHTML = '<option>אין קולות ספרדיים בטלפון הזה</option>'; return; }
  const cur = esVoices.length ? [voiceFor(0)?.voiceURI, voiceFor(1)?.voiceURI] : [VS.ta, VS.tb];
  [a, b].forEach((sel, i) => { sel.innerHTML = opts.map(([val, n]) => `<option value="${esc(val)}" ${val === cur[i] ? 'selected' : ''}>${esc(n)}</option>`).join(''); });
}
function hush() { try { speechSynthesis.cancel(); } catch {} try { ttsNS?.stop(); } catch {} }
const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>';
const STAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z"/></svg>';
const spk = es => `<button class="ico" data-act="say" data-es="${esc(es)}" aria-label="השמע">${SPK}</button>`;

// ---------- חזרה מרווחת ----------
const td = () => dnum(today());
function wstat(id) { return S.prog.w[id] || null; } // [box, due, right, wrong, star]
function mark(id, ok) {
  const s = S.prog.w[id] ? S.prog.w[id].slice() : [0, td(), 0, 0, 0];
  if (ok) { s[0] = Math.min(s[0] + 1, 6); s[2]++; } else { s[0] = 0; s[3]++; }
  s[1] = td() + INTERVALS[s[0]];
  S.prog.w[id] = s;
}
function toggleStar(id) { const s = S.prog.w[id] ? S.prog.w[id].slice() : [0, td(), 0, 0, 0]; s[4] = s[4] ? 0 : 1; S.prog.w[id] = s; save(); }
function logAnswer(ok) { const k = today(); const l = S.prog.log[k] || { a: 0, c: 0 }; l.a++; if (ok) l.c++; S.prog.log[k] = l; }
const seenCount = p => Object.keys(p?.w || {}).length;
const mastered = p => Object.values(p?.w || {}).filter(s => s[0] >= 3).length;
const needWords = () => Object.entries(S.prog.w).filter(([id, s]) => VBY[id] && ((s[3] > 0 && s[0] < 3) || s[4])).sort((a, b) => b[1][3] - a[1][3] || a[1][0] - b[1][0]).map(([id]) => id);
const dueWords = () => Object.entries(S.prog.w).filter(([id, s]) => VBY[id] && s[1] <= td()).sort((a, b) => a[1][0] - b[1][0] || b[1][3] - a[1][3]).map(([id]) => id);
function streak(p) { let n = 0, d = td(); if (!p?.log?.[fromDnum(d)]) d--; while (p?.log?.[fromDnum(d)]) { n++; d--; } return n; }
const doneLessons = p => Object.keys(p?.ls || {}).filter(k => LBY[k]);
const nextLesson = () => L.find(l => !S.prog.ls[l.id]) || null;

// ---------- יעדים ----------
function goals(m) {
  const slow = /רותם/.test(m?.name || '');
  return { start: m?.start || START, g1: m?.goal1 || (slow ? '2027-09-30' : '2027-04-30'), g2: m?.goal2 || (slow ? '2028-03-31' : '2027-09-30') };
}
function planAt(m, day) {
  const g = goals(m), s = dnum(g.start), a = dnum(g.g1), b = dnum(g.g2);
  if (day <= s) return 0; if (day <= a) return 14 * (day - s) / (a - s); if (day <= b) return 14 + 14 * (day - a) / (b - a); return 28;
}

// ---------- ניווט ----------
const curView = () => (location.hash.slice(1) || 'home').split('-')[0];
function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }
addEventListener('hashchange', route);

function route() {
  const h = location.hash.slice(1) || 'home';
  const v = h.split('-')[0];
  const app = $('#app');
  document.body.classList.toggle('kid', isKid());
  if (!me()) { $('#tabs').classList.add('hide'); app.innerHTML = viewWho(); return; }
  if (!S.prog) { S.prog = LS.get('prog.' + S.meId, null) || emptyProg(); }
  S.prog.dg ||= {};
  $('#tabs').classList.remove('hide');
  const tab = { lesson: 'lessons', talk: 'lessons', quiz: '', events: 'home', profile: 'home', exam: 'lessons' }[v] ?? v;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.t === tab));
  let html;
  switch (v) {
    case 'who': html = viewWho(); break;
    case 'lessons': html = viewLessons(); break;
    case 'lesson': html = viewLesson(h.slice(7)); break;
    case 'dict': html = viewDict(); break;
    case 'me': html = viewMe(); break;
    case 'graph': html = viewGraph(); break;
    case 'events': html = viewEvents(); break;
    case 'profile': html = viewProfile(); break;
    case 'quiz': html = S.quiz ? viewQuiz() : viewHome(); break;
    case 'talk': html = S.talk ? viewTalk() : viewLessons(); break;
    default: html = viewHome();
  }
  app.innerHTML = html;
  if (v === 'graph') drawGraph();
  if (v === 'dict') $('#dq')?.addEventListener('input', e => { S.dictQ = e.target.value; S.dictN = 60; $('#dres').innerHTML = dictRows(); });
  if (v === 'quiz') $('#ans')?.focus();
  if (v === 'profile') fillVoiceSel();
  if (v !== 'talk' && v !== 'lesson') { S.playTok = (S.playTok || 0) + 1; S.playing = null; S.paused = false; }
  hot();
}
const top = (title, sub, extra = '') => `<div class="top">${SKY}<div class="in"><div class="row"><div><h1>${title}</h1>${sub ? `<small>${sub}</small>` : ''}</div>${extra}</div></div></div>`;
const SKY = `<svg class="sky" viewBox="0 0 600 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><g fill="#fff"><path d="M0 120V92h40V70h18v22h30V60l14-16 14 16v32h22V78h40v42z"/><path d="M200 120V66h150v54h-24V88a26 26 0 0 0-52 0v32h-22V88a26 26 0 0 0-52 0v32zM196 60h158v-10H196zM255 50l20-18 20 18z"/><path d="M372 120V40l10-14 10 14v80zM400 120V74h46V52h10v22h30v46z"/><path d="M500 120V58h12V30h6v-8h4v8h6v28h12v62z"/><path d="M548 120V86h52v34z"/></g></svg>`;
const syncBanner = () => S.dbState === 'local' && !CL.ready ? `<div class="banner">ההתקדמות נשמרת בטלפון הזה. כדי להעביר אותה לטלפון אחר, השתמשו בקוד הגיבוי שבפרופיל.</div>` : '';

// ---------- מסך בחירת משתמש ----------
function viewWho() {
  const ms = S.members;
  return top('¡Hola! מי לומד/ת עכשיו?', 'בחרו את השם שלכם כדי שהמערכת תעקוב אחרי ההתקדמות') + `<main>
  ${S.dbState === 'wait' && !ms.length ? '<p class="mute center" style="margin-top:24px">טוען את בני המשפחה…</p>' : ''}
  <div class="who">${ms.map((m, i) => `<button data-act="pickme" data-id="${esc(m.id)}"><span class="av" style="background:${COLORS[i % COLORS.length]}">${esc(String(m.name).slice(0, 1))}</span>${esc(m.name)}<span class="small mute">${esc(ROLES[m.role] || '')}</span></button>`).join('')}</div>
  ${linkCard()}
  <div class="card"><h3>הרשמה של בן/בת משפחה</h3>
   <form id="addm"><label class="f" for="nm">שם</label><input class="t" id="nm" required maxlength="30" autocomplete="off">
   <label class="f" for="nr">שלב</label><select class="t" id="nr"><option value="adult">מבוגר/ת</option><option value="teen">נוער</option><option value="kid">ילד/ה (שאלות קצרות ובחירה בלבד)</option></select>
   <label class="f" for="nb">יום הולדת (לא חובה)</label><input class="t" type="date" id="nb">
   <div style="margin-top:14px"><button class="btn w">הרשמה</button></div></form></div>
  ${syncBanner()}</main>`;
}

// ---------- בית ----------
function viewHome() {
  const m = me(), p = S.prog, nl = nextLesson(), due = dueWords().length;
  const done = doneLessons(p).length, plan = planAt(m, td());
  const diff = done - Math.floor(plan);
  const ev = upcoming().slice(0, 2);
  return top(`<span class="es">¡Hola!</span> ${esc(m.name)}`, `${fmtDate(today())} · ${streak(p) ? `רצף של ${streak(p)} ימים` : 'בואו נתחיל רצף היום'}`, `<button class="chip" data-act="go" data-h="profile" aria-label="פרופיל והחלפת משתמש">${esc(m.name)} ▾</button>`) + `<main>
  ${nl ? `<div class="card"><span class="tag">השיעור הבא · רמה ${nl.lv}</span><h2 style="margin-top:8px">${nl.n}. ${esc(nl.he)}</h2><div class="es mute" style="text-align:right">${esc(nl.es)}</div>
   <div class="row" style="margin-top:12px"><button class="btn" data-act="go" data-h="lesson-${nl.id}">להמשיך ללמוד</button></div></div>`
   : `<div class="card"><h2>¡Enhorabuena! סיימת את כל 28 השיעורים</h2><p>אפשר להמשיך לתרגל מילים ולעשות מבחנים.</p></div>`}
  <div class="grid2">
   <div class="stat"><b>${done}<span class="small"> / 28</span></b><span>שיעורים שהושלמו</span></div>
   <div class="stat"><b>${mastered(p)}</b><span>מילים שנלמדו היטב</span></div>
  </div>
  <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">מילים לחזרה היום</h3><span class="tag ${due ? 'r' : ''}">${due}</span></div>
   <p class="mute small" style="margin:6px 0 12px">${due ? 'המערכת בחרה מילים שהגיע הזמן לחזור עליהן.' : 'אין מילים לחזרה כרגע. כל הכבוד!'}</p>
   <div class="row"><button class="btn y" data-act="practice" ${due ? '' : 'disabled'}>תרגול חזרה</button><button class="btn g" data-act="quick">בוחן מהיר</button></div></div>
  <div class="card"><h3>מול התוכנית</h3>
   <p style="margin:0 0 8px">${diff >= 0 ? `את/ה ${diff > 0 ? `מקדים/ה ב-${diff} שיעורים` : 'בדיוק בקצב'} 👍` : `חסרים ${-diff} שיעורים כדי להדביק את התוכנית`}</p>
   <div class="bar"><i style="width:${Math.min(100, done / 28 * 100)}%"></i></div>
   <p class="small mute" style="margin:6px 0 0">יעד רמה 1: ${fmtDate(goals(m).g1)} ${goals(m).g1.slice(0, 4)} · יעד רמה 2: ${fmtDate(goals(m).g2)} ${goals(m).g2.slice(0, 4)}</p></div>
  ${famCard()}
  ${linkCard()}
  <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">אירועים קרובים</h3><a href="#events" class="small">לכל האירועים</a></div>
   ${ev.map(evRow).join('')}</div>
  </main>`;
}

// ---------- שיעורים ----------
function viewLessons() {
  const p = S.prog, nl = nextLesson();
  const lvl = lv => L.filter(l => l.lv === lv).map(l => `<a class="lesson ${p.ls[l.id] ? 'done' : nl?.id === l.id ? 'next' : ''}" href="#lesson-${l.id}"><span class="num">${p.ls[l.id] ? '✓' : l.n}</span><span style="flex:1"><b>${esc(l.he)}</b><br><span class="es mute small">${esc(l.es)}</span></span>${talkDone(l.id) ? '<span class="tag">שיחה ✓</span> ' : ''}${p.ls[l.id] ? `<span class="tag">${p.ls[l.id].s}%</span>` : ''}</a>`).join('');
  const exam = (id, name, lv) => { const r = p.ex[id]; return `<button class="btn ${r && r.s >= 70 ? 'g' : 'y'}" data-act="exam" data-id="${id}" data-lv="${lv}">${name}${r ? ` · ${r.s}%` : ''}</button>`; };
  return top('שיעורים', '28 שיעורים בשתי רמות, לפי ספרי הקורס') + `<main>
  <div class="card"><h2>רמה 1 · ספרדית בסיסית</h2><p class="mute small">יעד: ${fmtDate(goals(me()).g1)} ${goals(me()).g1.slice(0, 4)}</p>${lvl(1)}
   <div class="row" style="margin-top:12px">${exam('b-mid', 'מבחן אמצע (1–7)', 1)}${exam('b-fin', 'מבחן מסכם רמה 1', 1)}</div></div>
  <div class="card"><h2>רמה 2 · ספרדית למתקדמים</h2><p class="mute small">יעד: ${fmtDate(goals(me()).g2)} ${goals(me()).g2.slice(0, 4)}</p>${lvl(2)}
   <div class="row" style="margin-top:12px">${exam('a-mid', 'מבחן אמצע (1–7)', 2)}${exam('a-fin', 'מבחן מסכם רמה 2', 2)}</div></div>
  </main>`;
}
function viewLesson(id) {
  const l = LBY[id]; if (!l) return viewLessons();
  const ws = lessonWords(id), t = S.lessonTab;
  const tabs = [['words', 'אוצר מילים'], ['cards', 'כרטיסיות'], ['grammar', 'דקדוק'], ['talk', 'שיחה'], ['quiz', 'בוחן']];
  let body = '';
  if (t === 'words') body = `<ul class="list">${ws.map(wordRow).join('')}</ul>`;
  else if (t === 'cards') body = flashView(id);
  else if (t === 'grammar') body = l.g.map(g => `<div class="card"><h3>${esc(g.h)}</h3>${g.p ? `<p style="margin:0 0 6px">${esc(g.p)}</p>` : ''}${g.t ? `<table class="g">${g.t.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>` : ''}</div>`).join('');
  else if (t === 'talk') body = talkIntro(id);
  else body = `<div class="card"><h3>בוחן שיעור ${l.n}</h3><p>${isKid() ? '6 שאלות, רובן האזנה, בלי כתיבה.' : listenOnly() ? '10 שאלות: בעיקר האזנה, וגם אוצר מילים ודקדוק. בלי כתיבה.' : '10 שאלות: אוצר מילים, האזנה, כתיבה ודקדוק.'} ציון 70% ומעלה מסמן את השיעור כהושלם.</p>
    ${S.prog.ls[id] ? `<p class="tag">הושלם · ${S.prog.ls[id].s}% · ${fmtDate(S.prog.ls[id].d)}</p>` : ''}
    <button class="btn w" data-act="lquiz" data-id="${id}">להתחיל בוחן</button></div>
    ${l.q.length && !isKid() ? `<div class="card"><h3>תרגול דקדוק בלבד</h3><p class="mute small">${l.q.length} משפטי השלמה, בסגנון דפי העבודה.</p><button class="btn g w" data-act="gquiz" data-id="${id}">תרגול השלמה</button></div>` : ''}`;
  return top(`${l.n}. ${esc(l.he)}`, `<span class="es">${esc(l.es)}</span> · רמה ${l.lv}`, `<button class="chip" data-act="go" data-h="lessons">חזרה</button>`) + `<main>
   <div class="card"><b>בשיעור זה נלמד:</b><ul style="margin:6px 0 0;padding-inline-start:20px">${l.goals.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>
   <div class="seg" role="tablist">${tabs.map(([k, n]) => `<button role="tab" aria-selected="${k === t}" class="${k === t ? 'on' : ''}" data-act="ltab" data-t="${k}">${n}</button>`).join('')}</div>
   ${body}</main>`;
}
function wordRow(w) {
  const s = S.prog.w[w.id];
  return `<li><div class="tx"><div class="es">${esc(w.es)}</div><div>${esc(w.he)}${w.n ? ` · <span class="es small">${esc(w.n)}</span>` : ''}</div></div>${spk(w.es)}<button class="ico ${s?.[4] ? 'on' : ''}" data-act="star" data-id="${w.id}" aria-label="סמן לתרגול" aria-pressed="${!!s?.[4]}">${STAR}</button></li>`;
}
function flashView(id) {
  if (!S.flash || S.flash.lid !== id) S.flash = { lid: id, order: shuffle(lessonWords(id).map(w => w.id)), i: 0, open: false };
  const f = S.flash; if (f.i >= f.order.length) return `<div class="card center"><h3>סיימת את כל הכרטיסיות!</h3><button class="btn" data-act="freset">שוב מההתחלה</button></div>`;
  const w = VBY[f.order[f.i]];
  return `<p class="mute small center">כרטיס ${f.i + 1} מתוך ${f.order.length} · הקישו על הכרטיס כדי לראות את התרגום</p>
   <button class="flash" data-act="flip"><span class="big">${esc(w.es)}</span>${f.open ? `<span class="he">${esc(w.he)}</span>` : ''}</button>
   <div class="row" style="margin-top:12px;justify-content:center">${spk(w.es)}<button class="btn g" data-act="fnext" data-ok="0">עוד לא</button><button class="btn" data-act="fnext" data-ok="1">ידעתי</button></div>`;
}

// ---------- בחנים ----------
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\([^)]*\)/g, '').replace(/[¡!¿?.,…"]/g, '').replace(/\s+/g, ' ').trim();
const stripArt = s => s.replace(/^(el|la|los|las|un|una|unos|unas) /, '');
function accepts(es) {
  const out = new Set();
  for (let part of String(es).split(/\s*[\/,]\s*(?=[A-Za-zÁÉÍÓÚáéíóúñ¡¿])/)) {
    part = norm(part); if (!part) continue;
    out.add(part); out.add(stripArt(part));
  }
  const m = String(es).match(/^(.*?)o\/a\b(.*)$/i); // Alto/a
  if (m) { out.add(norm(m[1] + 'o' + m[2])); out.add(norm(m[1] + 'a' + m[2])); }
  return [...out];
}
const typable = w => w.es.length <= 22 && !/\.\.\.|…|=|\/\s*\w+\s*\//.test(w.es);
function distractors(w, field, n) {
  const pool = V.filter(x => x.id !== w.id && x[field] !== w[field] && norm(x[field]) !== norm(w[field]));
  const same = pool.filter(x => x.lid === w.lid), lvl = pool.filter(x => x.lid[0] === w.lid[0]);
  const out = []; for (const x of [...shuffle(same), ...shuffle(lvl)]) { if (out.length >= n) break; if (!out.some(o => o[field] === x[field])) out.push(x); }
  return out.map(x => x[field]);
}
function wordQ(w, type) {
  if (type === 'type') return { k: 'type', w: w.id, prompt: w.he, hint: 'כתבו בספרדית (אפשר בלי סימני הטעמה)', ans: w.es };
  if (type === 'he2es') return { k: 'mc', w: w.id, prompt: w.he, hint: 'איך אומרים בספרדית?', ans: w.es, opts: shuffle([w.es, ...distractors(w, 'es', 3)]), optEs: 1 };
  if (type === 'listen') return { k: 'mc', w: w.id, listen: 1, prompt: '', hint: 'הקשיבו – מה שמעתם?', ans: w.he, opts: shuffle([w.he, ...distractors(w, 'he', 3)]), es: w.es };
  return { k: 'mc', w: w.id, prompt: w.es, promptEs: 1, hint: 'מה התרגום?', ans: w.he, opts: shuffle([w.he, ...distractors(w, 'he', 3)]) };
}
function gramQ(lid, i) { const q = LBY[lid].q[i]; return { k: 'mc', g: lid + ':' + i, prompt: q[0], promptEs: 1, hint: q[3], ans: q[1], opts: shuffle([q[1], ...q[2]]), optEs: 1 }; }
function buildQuiz({ title, lids, n, words, gram = .3, onlyGram, kind, id }) {
  const kid = isKid();
  n = kid ? Math.min(n, 6) : n;
  const qs = [];
  if (onlyGram) { for (const lid of lids) LBY[lid].q.forEach((_, i) => qs.push(gramQ(lid, i))); }
  else {
    const gItems = kid ? [] : lids.flatMap(lid => LBY[lid].q.map((_, i) => [lid, i]));
    const nG = Math.min(gItems.length, Math.round(n * gram));
    let pool = words ? words.map(id => VBY[id]).filter(Boolean) : V.filter(w => lids.includes(w.lid));
    const ws = pick(pool, n - nG);
    const types = listenOnly() ? ['listen', 'listen', 'es2he', 'listen', 'he2es'] : ['es2he', 'he2es', 'listen', 'type', 'type'];
    ws.forEach((w, i) => { let t = types[i % types.length]; if (t === 'type' && !typable(w)) t = 'he2es'; qs.push(wordQ(w, t)); });
    pick(gItems, nG).forEach(([lid, i]) => qs.push(gramQ(lid, i)));
  }
  S.quiz = { title, kind, id, qs: onlyGram ? qs : shuffle(qs), i: 0, res: [], answered: null };
  go('quiz');
}
function viewQuiz() {
  const z = S.quiz, q = z.qs[z.i];
  if (!q) return viewResult();
  const a = z.answered;
  const bars = `<div class="prog">${z.qs.map((_, i) => `<i class="${i < z.res.length ? (z.res[i].ok ? 'ok' : 'bad') : i === z.i ? 'cur' : ''}"></i>`).join('')}</div>`;
  let body;
  if (q.k === 'type') body = `<form id="tform"><input class="t ltr" id="ans" lang="es" autocomplete="off" autocapitalize="off" spellcheck="false" ${a ? 'disabled' : ''} value="${esc(a?.val || '')}" aria-label="התשובה בספרדית"><div style="margin-top:10px">${a ? '' : '<button class="btn w">בדיקה</button>'}</div></form>`;
  else body = `<div class="opts">${q.opts.map((o, i) => { let c = ''; if (a) { if (o === q.ans) c = 'ok'; else if (i === a.i) c = 'bad'; } return `<button class="opt ${c} ${q.optEs ? 'es' : ''}" style="${q.optEs ? 'text-align:left' : ''}" data-act="opt" data-i="${i}" ${a ? 'disabled' : ''}>${esc(o)}</button>`; }).join('')}</div>`;
  const fb = a ? `<div class="fb ${a.ok ? 'ok' : 'bad'}">${a.ok ? '¡Muy bien! נכון' : `התשובה הנכונה: <span class="es">${esc(q.k === 'type' ? q.ans : q.ans)}</span>`}${q.w && !q.listen && q.k !== 'type' ? '' : ''}${q.w ? `<div class="row" style="margin-top:6px">${spk(VBY[q.w].es)}<span><span class="es">${esc(VBY[q.w].es)}</span> – ${esc(VBY[q.w].he)}</span></div>` : ''}</div><button class="btn w" style="margin-top:12px" data-act="qnext" id="qn">${z.i + 1 < z.qs.length ? 'הבא' : 'לתוצאות'}</button>` : '';
  return top(esc(z.title), `שאלה ${z.i + 1} מתוך ${z.qs.length}`, `<button class="chip" data-act="qexit">יציאה</button>`) + `<main class="q">${bars}
   ${q.listen ? `<div class="center" style="margin:22px 0 8px"><button class="btn y" data-act="say" data-es="${esc(q.es)}">${SPK.replace('<svg', '<svg width="24" height="24"')} השמע שוב</button></div>` : `<div class="prompt ${q.promptEs ? 'es' : ''}">${esc(q.prompt)}</div>`}
   ${q.promptEs && !q.g ? `<div class="center">${spk(q.prompt)}</div>` : ''}
   <div class="hint">${esc(q.hint)}</div>${body}${fb}</main>`;
}
function answer(ok, extra) {
  const z = S.quiz, q = z.qs[z.i];
  z.answered = { ok, ...extra };
  z.res.push({ ok, q });
  if (q.w) mark(q.w, ok);
  logAnswer(ok); save(); route();
  if (q.w && !q.listen) { /* השמעה אחרי תשובה רק לפי בקשה */ }
  $('#qn')?.focus();
}
function viewResult() {
  const z = S.quiz, ok = z.res.filter(r => r.ok).length, sc = Math.round(ok / z.res.length * 100);
  if (!z.saved) {
    z.saved = 1;
    if (z.kind === 'lesson' && sc >= 70 && (!S.prog.ls[z.id] || S.prog.ls[z.id].s < sc)) S.prog.ls[z.id] = { s: sc, d: S.prog.ls[z.id]?.d || today() };
    if (z.kind === 'lesson' && S.prog.ls[z.id] && sc >= 70) S.prog.ls[z.id].s = Math.max(S.prog.ls[z.id].s, sc);
    if (z.kind === 'exam') { const r = S.prog.ex[z.id]; if (!r || r.s < sc) S.prog.ex[z.id] = { s: sc, d: today() }; }
    save();
  }
  const wrong = z.res.filter(r => !r.ok);
  const pass = sc >= 70;
  return top(pass ? '¡Fantástico!' : '¡Ánimo! כמעט', esc(z.title)) + `<main>
   <div class="card center"><div style="font-size:56px;font-weight:800;color:${pass ? 'var(--ok)' : 'var(--redd)'}">${sc}%</div><p>${ok} נכונות מתוך ${z.res.length}${z.kind === 'lesson' ? (pass ? ' · השיעור סומן כהושלם' : ' · צריך 70% כדי להשלים את השיעור') : ''}</p>
   <div class="row" style="justify-content:center">${z.kind === 'lesson' && pass && D[z.id] ? `<button class="btn y" data-act="golt" data-id="${z.id}">עכשיו – תרגול שיחה</button>` : ''}<button class="btn" data-act="qagain">שוב</button><button class="btn g" data-act="go" data-h="${z.kind === 'lesson' || z.kind === 'gram' ? 'lesson-' + z.id : 'home'}">סיום</button></div></div>
   ${wrong.length ? `<div class="card"><h3>לחזור על אלה</h3><p class="small mute">המילים נוספו לאזור האישי לתרגול.</p><ul class="list">${wrong.map(r => r.q.w ? wordRow(VBY[r.q.w]) : `<li><div class="tx"><div class="es">${esc(r.q.prompt.replace('___', r.q.ans))}</div><div>${esc(r.q.hint)}</div></div></li>`).join('')}</ul></div>` : ''}
  </main>`;
}


// ---------- שיחה ----------
const D = window.DIALOGS || {};
S.liveEcho = LS.get('liveEcho', false);
const SRC = window.SpeechRecognition || window.webkitSpeechRecognition;
let srOk = !!SRC;
const NAME_ES = { adi: 'Adi', uri: 'Uri', nadav: 'Nadav', nevo: 'Nevo', nir: 'Nir', rotem: 'Rotem' };
function ageFrom(b) { const t = today(); let a = +t.slice(0, 4) - +b.slice(0, 4); if (t.slice(5) < b.slice(5)) a--; return a; }
function learner() {
  const m = me(), x = FAM_EXTRA[m.id] || {}, from = (m.from || 'Israel').trim();
  const age = m.age ? +m.age : x.age && !m.birthday ? x.age : (/^\d{4}-/.test(m.birthday || '') ? ageFrom(m.birthday) : null);
  return { name: m.name, nameEs: m.nameEs || NAME_ES[m.id] || m.name, g: m.gender || x.gender || '', age, from, fromHe: /^isra/i.test(from) ? 'ישראל' : from };
}
function who(dg, r, mine) { const b = dg.r[r]; if (!mine) return { ...b, nameEs: b.name }; const L = learner(); return { ...b, ...L, age: L.age ?? b.age }; }
function fill(str, info, he, g) {
  g = g ?? info.g;
  return str.replace(/\{(name|age|from|fromHe)\}/g, (_, k) => k === 'name' ? (he ? info.name : info.nameEs) : (info[k] ?? ''))
    .replace(/\[\[([^|\]]*)\|([^\]]*)\]\]/g, (_, a, b) => g === 'f' ? b : g === 'm' ? a : he ? a + '/' + b : a);
}
const variants = (str, info) => info.g ? [fill(str, info)] : [...new Set([fill(str, info, 0, 'm'), fill(str, info, 0, 'f')])];
const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function slotRe(str) {
  const parts = str.split(/(\{\w+\}|\[\[[^\]]+\]\])/);
  return new RegExp('^' + parts.map(p => /^\{/.test(p) ? '(.+)' : /^\[\[/.test(p) ? '(' + p.slice(2, -2).split('|').map(x => reEsc(norm(x))).join('|') + ')' : reEsc(norm(p))).join('\\s*') + '$');
}
function wsim(a, b) {
  const x = norm(a).split(' '), y = norm(b).split(' '), d = Array.from({ length: x.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return 1 - d[x.length][y.length] / Math.max(x.length, y.length);
}
function talkCheck(line, info, input, min) {
  if (!norm(input)) return false;
  if (variants(line[1], info).some(v => wsim(v, input) >= min)) return true;
  return min < 1 && slotRe(line[1]).test(norm(input));
}
const talkDone = lid => Object.values(S.prog?.dg?.[lid] || {}).some(s => s >= 70);
function bubble(dg, i, mine, cls = '') {
  const ln = dg.l[i], info = who(dg, ln[0], mine), es = fill(ln[1], info), he = fill(ln[2], info, 1);
  return `<button class="bub ${ln[0]} ${mine ? 'me' : ''} ${cls}" data-act="sayline" data-es="${esc(es)}" data-v="${ln[0] === 'B' ? 1 : 0}"><span class="who">${esc(mine ? 'את/ה' : info.name)}</span><span class="es">${esc(es)}</span>${S.showHe ? `<span class="he">${esc(he)}</span>` : ''}</button>`;
}
function talkIntro(id) {
  const dg = D[id]; if (!dg) return '<p class="mute">אין שיחה לשיעור הזה.</p>';
  const res = S.prog.dg[id] || {}, A = dg.r.A.name, B = dg.r.B.name;
  return `<div class="card"><h3>שיחה בין <span class="es">${esc(A)}</span> ל<span class="es">${esc(B)}</span></h3><p class="small mute" style="margin-top:0">הקשיבו לשיחה המלאה, ואז שחקו תפקיד: אתם עונים, והאפליקציה משחקת את הצד השני. בשורות שלכם נכנסים הפרטים שלכם – שם, גיל ומאיפה אתם.</p>
   <div class="row" id="pctl">${pctlInner(id)}</div><div class="row" style="margin-top:8px"><button class="btn g" data-act="hetog">${S.showHe ? 'הסתרת התרגום' : 'הצגת התרגום'}</button></div></div>
   <div class="chat" id="chat">${dg.l.map((_, i) => bubble(dg, i, false)).join('')}</div>
   <div class="card"><h3>משחק תפקידים</h3><div class="grid2">
    <button class="btn" data-act="talkgo" data-id="${id}" data-r="A">אני <span class="es">${esc(A)}</span>${res.A != null ? ` · ${res.A}%` : ''}</button>
    <button class="btn" data-act="talkgo" data-id="${id}" data-r="B">אני <span class="es">${esc(B)}</span>${res.B != null ? ` · ${res.B}%` : ''}</button></div>
    <p class="small mute" style="margin-bottom:0">כדאי לשחק את שני התפקידים. 70% ומעלה מסמן את השיחה כהושלמה.</p></div>
   <div class="card"><h3>שיחה רציפה</h3><p class="small mute" style="margin-top:0">האפליקציה אומרת את השורות של הצד השני, ואתם עונים בקול. כשסיימתם לענות לוחצים "עניתי", והשיחה ממשיכה. בלי ציון, רק תרגול דיבור.</p>
    <div class="grid2"><button class="btn y" data-act="livego" data-id="${id}" data-r="A">אני <span class="es">${esc(A)}</span></button><button class="btn y" data-act="livego" data-id="${id}" data-r="B">אני <span class="es">${esc(B)}</span></button></div>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="lecho" ${S.liveEcho ? 'checked' : ''}> להשמיע את התשובה הנכונה אחרי כל תשובה שלי</label></div>`;
}
const pctlInner = id => S.playing === id
  ? `<button class="btn y" data-act="ppause">${S.paused ? '▶ המשך' : '⏸ השהייה'}</button><button class="btn g" data-act="pstop">⏹ עצירה</button>`
  : `<button class="btn y" data-act="playall" data-id="${id}">▶ השמעת כל השיחה</button>`;
function setPctl(id) { const c = $('#pctl'); if (c && id) c.innerHTML = pctlInner(id); }
async function holdIfPaused(alive) { while (S.paused && alive()) await sleep(200); }
// משמיע שורה; השהייה באמצע עוצרת את הדיבור ומשמיעה את השורה מחדש אחרי ההמשך
async function speakLine(text, v, alive) {
  for (;;) {
    await holdIfPaused(alive); if (!alive()) return false;
    const t0 = Date.now(); await say(text, { v });
    if (!alive()) return false;
    if (S.paused) continue;
    await sleep(Date.now() - t0 < 500 ? 1600 : 300);
    await holdIfPaused(alive); return alive();
  }
}
async function playAll(id) {
  const dg = D[id], tok = S.playTok = (S.playTok || 0) + 1, alive = () => S.playTok === tok;
  S.playing = id; S.paused = false; setPctl(id);
  for (let i = 0; i < dg.l.length && alive(); i++) {
    const bubs = document.querySelectorAll('#chat .bub');
    bubs.forEach((b, j) => b.classList.toggle('now', j === i));
    bubs[i]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const ln = dg.l[i];
    if (!await speakLine(fill(ln[1], who(dg, ln[0], false)), ln[0] === 'B' ? 1 : 0, alive)) break;
  }
  if (alive()) { S.playing = null; S.paused = false; setPctl(id); document.querySelectorAll('#chat .bub').forEach(b => b.classList.remove('now')); }
}
function talkStart(id, role, live) {
  S.playTok = (S.playTok || 0) + 1; S.playing = null; S.paused = false;
  S.talk = { lid: id, role, live: !!live, hint: false, i: 0, res: [], mode: (listenOnly() && S.talkMode === 'type' ? '' : S.talkMode) || (listenOnly() ? 'pick' : 'tiles'), answered: null, opts: null, tiles: null, picked: [] };
  go('talk'); talkRun();
}
async function talkRun() {
  const z = S.talk, dg = D[z.lid], tok = z.tok = (z.tok || 0) + 1, alive = () => S.talk === z && z.tok === tok;
  while (z.i < dg.l.length && dg.l[z.i][0] !== z.role) {
    route();
    const ln = dg.l[z.i];
    if (!await speakLine(fill(ln[1], who(dg, ln[0], false)), ln[0] === 'B' ? 1 : 0, alive)) return;
    z.i++;
  }
  z.answered = null; z.opts = null; z.tiles = null; z.picked = []; z.heard = ''; z.hint = false;
  route();
  document.querySelector('.turn, .bub.now')?.scrollIntoView({ block: 'nearest' });
}
function talkPrep(z, dg, info) {
  const ln = dg.l[z.i], model = variants(ln[1], info)[0];
  if (!z.opts) {
    const others = dg.l.filter((x, j) => j !== z.i && x[0] === z.role).map(x => fill(x[1], info)).filter(x => norm(x) !== norm(model));
    z.opts = shuffle([model, ...pick(others, 2)]);
  }
  if (!z.tiles) {
    const words = model.split(' ');
    const extra = pick(dg.l.filter((x, j) => j !== z.i).flatMap(x => fill(x[1], info).split(' ')).filter(w => !words.some(v => norm(v) === norm(w))), words.length > 6 ? 3 : 2);
    z.tiles = shuffle([...words, ...extra]);
  }
  return model;
}
function viewTalk() {
  const z = S.talk, dg = D[z.lid], l = LBY[z.lid], me_ = who(dg, z.role, true);
  const hist = dg.l.slice(0, z.i + 1).map((ln, i) => i < z.i || ln[0] !== z.role ? bubble(dg, i, ln[0] === z.role, i === z.i ? 'now' : '') : '').join('');
  const head = top(`${z.live ? 'שיחה רציפה' : 'שיחה'} · ${esc(l.he)}`, `את/ה משחק/ת את ${esc(dg.r[z.role].name)}`, `<button class="chip" data-act="talkexit">יציאה</button>`);
  if (z.i >= dg.l.length) return head + talkResult();
  const ln = dg.l[z.i];
  if (ln[0] !== z.role) return head + `<main><div class="chat">${hist}</div><p class="center mute">${S.paused ? 'מושהה' : esc(dg.r[ln[0]].name) + ' מדבר/ת…'}</p>
   <div class="row" style="justify-content:center"><button class="btn y" data-act="ppause">${S.paused ? '▶ המשך' : '⏸ השהייה'}</button><button class="btn g" data-act="talkexit">⏹ עצירה</button></div></main>`;
  if (z.live) {
    const model = variants(ln[1], me_)[0];
    return head + `<main><div class="chat">${hist}</div><div class="card turn"><span class="tag">תורך · ענו בקול</span>
     <p style="font-size:20px;font-weight:700;margin:8px 0 10px">${esc(fill(ln[2], me_, 1))}</p>
     ${z.hint ? `<div class="row" style="margin-bottom:6px">${spk(model)}<span class="es" style="font-size:19px">${esc(model)}</span></div>` : `<button class="btn g" data-act="thint">רמז: איך אומרים?</button>`}
     <button class="btn w" data-act="tlive" id="tlv" style="margin-top:12px">עניתי · המשך ▶</button></div></main>`;
  }
  const model = talkPrep(z, dg, me_), a = z.answered;
  const modes = [['pick', 'בחירה'], ['tiles', 'סידור מילים'], ...(listenOnly() ? [] : [['type', 'הקלדה']]), ...(srOk ? [['mic', 'דיבור']] : [])];
  let input = '';
  if (a) input = '';
  else if (z.mode === 'pick') input = `<div class="opts">${z.opts.map((o, i) => `<button class="opt es" style="text-align:left" data-act="tpick" data-i="${i}">${esc(o)}</button>`).join('')}</div>`;
  else if (z.mode === 'tiles') input = `<div class="built es" aria-live="polite">${z.picked.map((ti, k) => `<button class="tile on" data-act="tunpick" data-k="${k}">${esc(z.tiles[ti])}</button>`).join('') || '<span class="mute">הקישו על המילים לפי הסדר</span>'}</div>
     <div class="tiles es">${z.tiles.map((w, ti) => z.picked.includes(ti) ? '' : `<button class="tile" data-act="ttile" data-i="${ti}">${esc(w)}</button>`).join('')}</div>
     <div class="row" style="margin-top:10px"><button class="btn" data-act="tcheck" ${z.picked.length ? '' : 'disabled'}>בדיקה</button><button class="btn g" data-act="tclear">ניקוי</button></div>`;
  else if (z.mode === 'type') input = `<form id="talkform"><input class="t ltr" id="tans" lang="es" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="התשובה שלך בספרדית"><button class="btn w" style="margin-top:10px">בדיקה</button></form>`;
  else input = `<div class="center"><button class="btn y" data-act="tmic" id="micb" style="min-width:60%">התחילו לדבר</button><p class="small mute" id="heard">${esc(z.heard || '')}</p></div>`;
  const fb = a ? `<div class="fb ${a.ok ? 'ok' : 'bad'}">${a.ok ? '¡Muy bien! ' : 'כמעט. כך אומרים: '}<div class="row" style="margin-top:6px">${spk(model)}<span class="es">${esc(model)}</span></div>${a.val && !a.ok ? `<div class="small mute">כתבת/אמרת: <span class="es">${esc(a.val)}</span></div>` : ''}</div>
     <div class="row" style="margin-top:12px">${a.ok ? '' : '<button class="btn g" data-act="tretry">ניסיון נוסף</button>'}<button class="btn" data-act="tnext" id="tn">המשך</button></div>` : '';
  return head + `<main><div class="prog">${dg.l.map((x, i) => x[0] === z.role ? `<i class="${i < z.i ? (z.res.find(r => r.i === i)?.ok ? 'ok' : 'bad') : i === z.i ? 'cur' : ''}"></i>` : '').join('')}</div>
   <div class="chat">${hist}</div>
   <div class="card turn"><span class="tag">תורך</span><p style="font-size:20px;font-weight:700;margin:8px 0 4px">${esc(fill(ln[2], me_, 1))}</p><p class="small mute" style="margin:0 0 10px">איך אומרים את זה בספרדית?</p>
   ${a ? '' : `<div class="seg">${modes.map(([k, n]) => `<button class="${z.mode === k ? 'on' : ''}" data-act="tmode" data-m="${k}">${n}</button>`).join('')}</div>`}
   ${input}${fb}</div></main>`;
}
function talkAnswer(ok, val) {
  const z = S.talk, dg = D[z.lid];
  if (!z.res.some(r => r.i === z.i)) z.res.push({ i: z.i, ok });
  z.answered = { ok, val };
  if (ok) say(fill(dg.l[z.i][1], who(dg, z.role, true)), { v: z.role === 'B' ? 1 : 0 });
  route(); $('#tn')?.focus();
}
function talkResult() {
  const z = S.talk, ok = z.res.filter(r => r.ok).length, sc = z.res.length ? Math.round(ok / z.res.length * 100) : 0;
  if (z.live) {
    const other = z.role === 'A' ? 'B' : 'A', dg = D[z.lid];
    return `<main><div class="card center"><div style="font-size:44px">🎉</div><h3>¡Muy bien! סיימתם את השיחה</h3>
     <div class="row" style="justify-content:center"><button class="btn" data-act="livego" data-id="${z.lid}" data-r="${other}">עכשיו אני ${esc(dg.r[other].name)}</button><button class="btn g" data-act="livego" data-id="${z.lid}" data-r="${z.role}">שוב</button></div></div>
     <div class="card"><h3>השיחה המלאה</h3><div class="chat">${dg.l.map((ln, i) => bubble(dg, i, ln[0] === z.role)).join('')}</div></div></main>`;
  }
  if (!z.saved) { z.saved = 1; const d = S.prog.dg[z.lid] ||= {}; d[z.role] = Math.max(d[z.role] || 0, sc); logAnswer(true); save(); }
  const other = z.role === 'A' ? 'B' : 'A', dg = D[z.lid];
  return `<main><div class="card center"><div style="font-size:56px;font-weight:800;color:${sc >= 70 ? 'var(--ok)' : 'var(--redd)'}">${sc}%</div>
   <p>${ok} מתוך ${z.res.length} משפטים נכונים בניסיון הראשון${sc >= 70 ? ' · השיחה הושלמה' : ''}</p>
   <div class="row" style="justify-content:center"><button class="btn" data-act="talkgo" data-id="${z.lid}" data-r="${other}">עכשיו אני ${esc(dg.r[other].name)}</button><button class="btn g" data-act="talkgo" data-id="${z.lid}" data-r="${z.role}">שוב</button></div></div>
   <div class="card"><h3>השיחה המלאה</h3><div class="chat">${dg.l.map((ln, i) => bubble(dg, i, ln[0] === z.role)).join('')}</div></div></main>`;
}
function talkMic() {
  const z = S.talk, dg = D[z.lid], info = who(dg, z.role, true), b = $('#micb');
  let r; try { r = new SRC(); } catch { srOk = false; z.mode = 'tiles'; route(); return; }
  r.lang = 'es-ES'; r.interimResults = false; r.maxAlternatives = 4;
  r.onresult = e => { const alts = [...e.results[0]].map(x => x.transcript); const hit = alts.find(t => talkCheck(dg.l[z.i], info, t, .7)); talkAnswer(!!hit, hit || alts[0]); };
  r.onerror = e => { if (/not-allowed|service-not-allowed|audio-capture/.test(e.error)) { srOk = false; z.mode = 'tiles'; route(); } else { const h = $('#heard'); if (h) h.textContent = 'לא שמעתי. נסו שוב.'; if (b) b.textContent = 'התחילו לדבר'; } };
  r.onend = () => { if (b && !S.talk?.answered) b.textContent = 'התחילו לדבר'; };
  try { hush(); r.start(); if (b) b.textContent = 'מקשיב…'; } catch { srOk = false; z.mode = 'tiles'; route(); }
}

// ---------- מילון ----------
function dictMatches() {
  const q = norm(S.dictQ), f = S.dictF;
  return V.filter(w => (f === 'all' || (f === 'star' ? S.prog.w[w.id]?.[4] : f.length === 1 ? w.lid[0] === f : w.lid === f)) && (!q || norm(w.es).includes(q) || w.he.includes(S.dictQ.trim())));
}
function dictRows() {
  const r = dictMatches();
  return `<p class="small mute">${r.length} מילים וביטויים</p><ul class="list">${r.slice(0, S.dictN).map(w => wordRow(w).replace('</div></div>', ` <span class="tag">${LBY[w.lid].lv === 1 ? 'ר1' : 'ר2'}·${LBY[w.lid].n}</span></div></div>`)).join('')}</ul>${r.length > S.dictN ? '<button class="btn g w" data-act="more">עוד מילים</button>' : ''}`;
}
function viewDict() {
  const opt = (v, t) => `<option value="${v}" ${S.dictF === v ? 'selected' : ''}>${t}</option>`;
  return top('מילון', `${V.length} מילים וביטויים מהקורס · ספרדית ↔ עברית`) + `<main>
   <div class="card"><label class="f" for="dq" style="margin-top:0">חיפוש בספרדית או בעברית</label><input class="t" id="dq" type="search" value="${esc(S.dictQ)}" autocomplete="off" placeholder="לדוגמה: casa או בית">
   <label class="f" for="df">סינון</label><select class="t" id="df" data-act="dfilter">${opt('all', 'הכול')}${opt('star', 'מסומנות בכוכב')}${opt('b', 'רמה 1')}${opt('a', 'רמה 2')}${L.map(l => opt(l.id, `רמה ${l.lv} · שיעור ${l.n}: ${l.he}`)).join('')}</select></div>
   <div id="dres">${dictRows()}</div></main>`;
}
addEventListener('claude:export', e => { if (curView() === 'dict') e.detail?.setRows?.('#dres ul', dictMatches().map(w => ({ 'ספרדית': w.es, 'עברית': w.he, 'שיעור': LBY[w.lid].he }))); });

// ---------- אזור אישי ----------
function viewMe() {
  const p = S.prog, need = needWords(), due = dueWords();
  const exams = Object.entries(p.ex);
  return top('האזור האישי', 'מילים שדורשות תרגול נוסף חוזרות לכאן') + `<main>
   <div class="grid2"><div class="stat"><b>${seenCount(p)}</b><span>מילים שפגשת</span></div><div class="stat"><b>${mastered(p)}</b><span>מילים שנלמדו היטב</span></div>
   <div class="stat"><b>${need.length}</b><span>דורשות תרגול</span></div><div class="stat"><b>${streak(p)}</b><span>ימי רצף</span></div></div>
   <div class="card"><h3>תרגול חכם</h3><p class="small mute">${due.length} מילים מחכות לחזרה היום. מילה שעונים עליה נכון חוזרת אחרי 1, 3, 7, 14 ו-30 יום; טעות מחזירה אותה להתחלה.</p>
    <div class="row"><button class="btn" data-act="practice" ${due.length ? '' : 'disabled'}>חזרה על מילים (${due.length})</button><button class="btn y" data-act="hard" ${need.length ? '' : 'disabled'}>רק המילים הקשות</button></div></div>
   <div class="card"><h3>מילים שדורשות תרגול</h3>${need.length ? `<ul class="list">${need.slice(0, 80).map(id => wordRow(VBY[id]).replace('</div></div>', ` <span class="tag r">${S.prog.w[id][3]} טעויות</span></div></div>`)).join('')}</ul>` : '<p class="mute">עדיין אין. מילים שטועים בהן או שמסמנים בכוכב יופיעו כאן.</p>'}</div>
   ${exams.length ? `<div class="card"><h3>המבחנים שלי</h3><ul class="list">${exams.map(([k, r]) => `<li><div class="tx"><div>${{ 'b-mid': 'רמה 1 · מבחן אמצע', 'b-fin': 'רמה 1 · מבחן מסכם', 'a-mid': 'רמה 2 · מבחן אמצע', 'a-fin': 'רמה 2 · מבחן מסכם' }[k] || esc(k)}</div><div>${fmtDate(r.d)}</div></div><span class="tag ${r.s >= 70 ? '' : 'r'}">${r.s}%</span></li>`).join('')}</ul></div>` : ''}
  </main>`;
}

// ---------- התקדמות וגרף ----------
function viewGraph() {
  const m = me(), g = goals(m), done = doneLessons(S.prog).length, plan = planAt(m, td());
  const remainL1 = Math.max(0, 14 - doneLessons(S.prog).filter(k => k[0] === 'b').length), wks1 = Math.max(1, (dnum(g.g1) - td()) / 7);
  const remainAll = 28 - done, wks2 = Math.max(1, (dnum(g.g2) - td()) / 7);
  return top('ההתקדמות שלי', esc(m.name) + ' · שיעורים שהושלמו מול התוכנית') + `<main>
   <div class="card"><svg class="chart" id="chart" role="img" aria-label="גרף התקדמות מול התוכנית"></svg>
    <div class="row small" style="margin-top:6px"><span><b style="color:var(--red)">━</b> בפועל</span><span><b style="color:var(--mute)">┅</b> התוכנית</span></div></div>
   <div class="grid2"><div class="stat"><b>${done}</b><span>הושלמו עד היום</span></div><div class="stat"><b>${Math.floor(plan)}</b><span>לפי התוכנית היום</span></div></div>
   <div class="card"><h3>הקצב הדרוש</h3>
    <p style="margin:0">${remainL1 ? `לרמה 1 עד ${fmtDate(g.g1)}: <b>${(remainL1 / wks1).toFixed(1)}</b> שיעורים בשבוע` : 'רמה 1 הושלמה ✓'}</p>
    <p style="margin:6px 0 0">${remainAll ? `לרמה 2 עד ${fmtDate(g.g2)} ${g.g2.slice(0, 4)}: <b>${(remainAll / wks2).toFixed(1)}</b> שיעורים בשבוע` : 'כל הקורס הושלם ✓'}</p>
    <p class="small mute" style="margin:8px 0 0">את התאריכים אפשר לשנות בפרופיל.</p></div>
   ${famCard()}
  </main>`;
}
function famCard() {
  loadAll().then(() => { const el = $('#fam'); if (el) el.innerHTML = famRows(); });
  return `<div class="card fam"><h3>ההתקדמות של המשפחה</h3><p class="small mute" style="margin-top:0">אחוז מהקורס (28 שיעורים) · מילים שנלמדו היטב</p><div id="fam">${famRows()}</div>${S.dbState === 'local' ? '<p class="small mute" style="margin-bottom:0">מוצגת רק התקדמות שנשמרה בטלפון הזה.</p>' : ''}</div>`;
}
function famRows() {
  return S.members.map((m, i) => { const p = m.id === S.meId ? S.prog : S.all[m.id]; 
    if (!p && S.dbState === 'local') return `<div class="r"><b>${esc(m.name)}</b><div><div class="bar"></div><div class="small mute">אין נתונים בטלפון הזה</div></div><span class="tag">–</span></div>`;
    const d = doneLessons(p).length; const pl = Math.floor(planAt(m, td()));
    return `<div class="r"><b>${esc(m.name)}</b><div><div class="bar"><i style="width:${d / 28 * 100}%;background:${COLORS[i % COLORS.length]}"></i></div><div class="small mute">${d} שיעורים · ${mastered(p)} מילים · תוכנית: ${pl}</div></div><span class="tag ${d >= pl ? '' : 'r'}">${Math.round(d / 28 * 100)}%</span></div>`; }).join('') || '<p class="mute">אין עדיין נתונים</p>';
}
let chartRO = null;
function drawGraph() {
  const svg = $('#chart'); if (!svg) return;
  const draw = () => {
    const W = svg.clientWidth || 320, H = 260, pl = 30, pr = 12, pt = 14, pb = 30;
    const m = me(), g = goals(m), s = dnum(g.start), e = dnum(g.g2), x = d => pr + (W - pl - pr) * (1 - (d - s) / (e - s)), y = v => pt + (H - pt - pb) * (1 - v / 28);
    // ציר זמן מימין לשמאל (עברית)
    let h = '';
    for (const v of [0, 7, 14, 21, 28]) h += `<line x1="${pr}" x2="${W - pl}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" ${v === 14 ? 'stroke-dasharray="4 4"' : ''}/><text x="${W - pl + 6}" y="${y(v) + 4}" font-size="12" fill="var(--mute)">${v}</text>`;
    h += `<text x="${W - pl - 4}" y="${y(14) - 6}" font-size="12" fill="var(--mute)" text-anchor="start">סוף רמה 1</text><text x="${W - pl - 4}" y="${y(28) + 14}" font-size="12" fill="var(--mute)" text-anchor="start">סוף רמה 2</text>`;
    for (let d = new Date(g.start); dnum(ymd(d)) <= e; d.setMonth(d.getMonth() + 1)) { const dd = dnum(ymd(new Date(d.getFullYear(), d.getMonth(), 1))); if (dd < s) continue; h += `<text x="${x(dd)}" y="${H - 10}" font-size="11" fill="var(--mute)" text-anchor="middle">${MONTHS[d.getMonth()].slice(0, 3)}</text>`; }
    h += `<polyline fill="none" stroke="var(--mute)" stroke-width="2" stroke-dasharray="6 5" points="${x(s)},${y(0)} ${x(dnum(g.g1))},${y(14)} ${x(e)},${y(28)}"/>`;
    const ds = Object.values(S.prog.ls).map(r => dnum(r.d)).sort((a, b) => a - b);
    let pts = [[s, 0]], c = 0; for (const d of ds) { pts.push([Math.max(d, s), c]); c++; pts.push([Math.max(d, s), c]); } pts.push([Math.min(td(), e), c]);
    h += `<polyline fill="none" stroke="var(--red)" stroke-width="3.5" stroke-linejoin="round" points="${pts.map(([d, v]) => x(d) + ',' + y(v)).join(' ')}"/>`;
    const tx = x(Math.min(td(), e)); h += `<line x1="${tx}" x2="${tx}" y1="${pt}" y2="${H - pb}" stroke="var(--yel)" stroke-width="2"/><circle cx="${tx}" cy="${y(c)}" r="6" fill="var(--red)"/><text x="${tx - 8}" y="${y(c) - 10}" font-size="12" text-anchor="start" fill="var(--ink)">היום: ${c}</text>`;
    for (const [d, n] of [[dnum(g.g1), 'אפריל'], [e, 'יעד']]) h += `<circle cx="${x(d)}" cy="${y(d === e ? 28 : 14)}" r="5" fill="var(--yel)" stroke="var(--ink)"/>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = h;
  };
  chartRO?.disconnect(); chartRO = new ResizeObserver(draw); chartRO.observe(svg); draw();
}

// ---------- אירועים וחגים ----------
function nextOcc(d) {
  const t = today();
  if (d.length === 10) return d >= t ? d : null;
  const y = +t.slice(0, 4); const a = y + '-' + d; return a >= t ? a : (y + 1) + '-' + d;
}
function upcoming() {
  const t = td(), out = [];
  for (const e of window.SPAIN_EVENTS) { const d = nextOcc(e.d); if (d && dnum(d) - t <= 366) out.push({ type: 's', date: d, e }); }
  for (const m of S.members) if (m.birthday) { const d = nextOcc(m.birthday.slice(5)); const age = /^\d{4}/.test(m.birthday) ? +d.slice(0, 4) - +m.birthday.slice(0, 4) : null; out.push({ type: 'b', date: d, m, age }); }
  for (const e of S.events) if (e.date) { const d = e.yearly ? nextOcc(e.date.slice(5)) : (e.date >= today() ? e.date : null); if (d) out.push({ type: 'c', date: d, e }); }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function evRow(x) {
  const days = dnum(x.date) - td(), when = days === 0 ? 'היום!' : days === 1 ? 'מחר' : `בעוד ${days} ימים`;
  const words = ws => `<ul class="list">${ws.map(([es, he]) => `<li><div class="tx"><div class="es">${esc(es)}</div><div>${esc(he)}</div></div>${spk(es)}</li>`).join('')}</ul>`;
  if (x.type === 'b') return `<details class="card ev b"><summary><span class="evd">${fmtDate(x.date)}</span> · ${when}<h3 style="margin:4px 0 0">יום ההולדת של ${esc(x.m.name)}${x.age ? ` · ${x.age}` : ''}</h3><span class="es">¡Feliz cumpleaños, ${esc(x.m.name)}!${x.age ? ` Cumple ${x.age} años.` : ''}</span></summary>${words(window.BIRTHDAY_WORDS)}</details>`;
  if (x.type === 'c') return `<details class="card ev c"><summary><span class="evd">${fmtDate(x.date)}</span> · ${when}<h3 style="margin:4px 0 0">${esc(x.e.title)}</h3><span class="small mute">נוסף על ידי ${esc(x.e.by || '')}</span></summary>${x.e.note ? `<p>${esc(x.e.note)}</p>` : ''}${x.e.es ? `<div class="row">${spk(x.e.es)}<span class="es">${esc(x.e.es)}</span></div>` : ''}${x.e.by === me()?.name ? `<button class="btn g" style="margin-top:8px" data-act="delev" data-id="${esc(x.e.id)}">מחיקה</button>` : ''}</details>`;
  return `<details class="card ev"><summary><span class="evd">${fmtDate(x.date)}</span> · ${when} · <span class="small mute">${esc(x.e.city)}</span><h3 style="margin:4px 0 0">${esc(x.e.he)}</h3><span class="es">${esc(x.e.es)}</span></summary><p>${esc(x.e.info)}</p>${words(x.e.w)}</details>`;
}
function viewEvents() {
  const ev = upcoming();
  return top('חגים ואירועים', 'ספרד ומדריד, ימי הולדת ואירועים משפחתיים – כל אחד עם מילים חדשות', `<button class="chip" data-act="go" data-h="home">חזרה</button>`) + `<main>
   ${ev.map(evRow).join('')}
   <details class="card"><summary><h3 style="margin:0">+ הוספת אירוע מיוחד</h3></summary><form id="addev">
    <label class="f" for="et">שם האירוע</label><input class="t" id="et" required maxlength="60" placeholder="לדוגמה: טיול למדריד">
    <label class="f" for="ed">תאריך</label><input class="t" id="ed" type="date" required>
    <label class="f" for="ees">משפט בספרדית (לא חובה)</label><input class="t ltr" id="ees" maxlength="120" lang="es" placeholder="¡Nos vamos a Madrid!">
    <label class="f" for="en">הערה (לא חובה)</label><input class="t" id="en" maxlength="200">
    <label class="row" style="margin-top:10px"><input type="checkbox" id="ey" style="width:22px;height:22px"> חוזר כל שנה</label>
    <button class="btn w" style="margin-top:12px">הוספה</button></form></details></main>`;
}

// ---------- פרופיל ----------
function viewProfile() {
  const m = me(), g = goals(m);
  return top('פרופיל', esc(m.name), `<button class="chip" data-act="go" data-h="home">חזרה</button>`) + `<main>
   <div class="card"><form id="prof">
    <label class="f" for="pn">שם</label><input class="t" id="pn" value="${esc(m.name)}" required maxlength="30">
    <label class="f" for="pr">שלב</label><select class="t" id="pr">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${m.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <label class="row" style="margin-top:12px;gap:8px"><input type="checkbox" id="pl" style="width:22px;height:22px" ${listenOnly() ? 'checked' : ''}> בלי משימות כתיבה (דגש על שמיעה)</label>
    <label class="f" for="pb">יום הולדת</label><input class="t" type="date" id="pb" value="${esc(m.birthday || '')}">
    <p class="small mute" style="margin:14px 0 0">פרטים לשיחות – כך תענו כשאתם משחקים תפקיד:</p>
    <label class="f" for="pne">השם באותיות לטיניות</label><input class="t ltr" id="pne" value="${esc(m.nameEs || NAME_ES[m.id] || '')}" maxlength="30" placeholder="Nadav">
    <label class="f" for="pg">פנייה</label><select class="t" id="pg"><option value="">לא צוין (שתי הצורות)</option><option value="m" ${m.gender === 'm' ? 'selected' : ''}>זכר (cansado)</option><option value="f" ${m.gender === 'f' ? 'selected' : ''}>נקבה (cansada)</option></select>
    <label class="f" for="pa">גיל</label><input class="t" type="number" id="pa" min="3" max="120" inputmode="numeric" value="${esc(m.age || '')}">
    <label class="f" for="pf">מאיפה אני (בספרדית)</label><input class="t ltr" id="pf" value="${esc(m.from || 'Israel')}" maxlength="40">
    <label class="f" for="g1">יעד לסיום רמה 1</label><input class="t" type="date" id="g1" value="${esc(g.g1)}">
    <label class="f" for="g2">יעד לסיום רמה 2</label><input class="t" type="date" id="g2" value="${esc(g.g2)}">
    <button class="btn w" style="margin-top:14px">שמירה</button></form></div>
   <div class="card"><h3>קול ההקראה</h3><p class="small mute" style="margin-top:0">הקולות תלויים בטלפון. הבחירה נשמרת בטלפון הזה.</p>
    <label class="f" for="va">קול ראשי (מילים ודובר/ת ראשון/ה בשיחה)</label><select class="t" id="va"></select>
    <label class="f" for="vb">קול שני (דובר/ת שני/ה בשיחה)</label><select class="t" id="vb"></select>
    <label class="f" for="vr">מהירות</label><select class="t" id="vr">${[[.65, 'איטית מאוד'], [.75, 'איטית'], [.85, 'רגילה'], [1, 'מהירה']].map(([r, n]) => `<option value="${r}" ${VS.rate === r ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <div class="row" style="margin-top:12px"><button class="btn y" data-act="vtest" data-v="0">השמעה – קול ראשי</button><button class="btn g" data-act="vtest" data-v="1">השמעה – קול שני</button></div>
    <button class="btn w g" data-act="sndcheck" style="margin-top:10px">בדיקת שמע (אם לא שומעים כלום)</button><div id="sndres" class="small" style="margin-top:8px"></div>
    <p class="small mute" style="margin-bottom:0">באייפון אפשר להוריד קולות ספרדיים איכותיים יותר בחינם: הגדרות ← נגישות ← תוכן מוקרא ← קולות ← ספרדית (למשל Mónica או Jorge בגרסה המשופרת). אחרי ההורדה סגרו ופתחו את האפליקציה, והקול יופיע כאן.</p></div>
   ${linkCard()}${CL.code ? '<div class="card"><h3>חיבור למשפחה</h3><p class="small mute" style="margin:0">הטלפון הזה מחובר. ההתקדמות נשמרת אוטומטית לכל המשפחה.</p></div>' : ''}
   <div class="card"><button class="btn g w" data-act="switch">החלפת משתמש</button></div>
   <div class="card"><a href="#events" class="btn y w">חגים ואירועים</a></div>
   ${S.dbState === 'local' ? `<div class="card"><h3>גיבוי והעברה לטלפון אחר</h3>${syncBanner()}
    <button class="btn g w" data-act="bkcopy">העתקת קוד גיבוי</button><p class="small mute" id="bkmsg"></p>
    <label class="f" for="bkin">שחזור: הדביקו כאן קוד גיבוי</label><textarea class="t ltr" id="bkin" rows="3" spellcheck="false"></textarea>
    <button class="btn w" style="margin-top:10px" data-act="bkload">שחזור מהקוד</button></div>` : ''}</main>`;
}

// ---------- אירועי ממשק ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'say') { say(b.dataset.es); return; }
  if (a === 'go') { go(b.dataset.h); return; }
  if (a === 'pickme') { S.meId = b.dataset.id; LS.set('me', S.meId); S.prog = null; loadProg(S.meId).then(() => go('home')); route(); return; }
  if (a === 'switch') { clearTimeout(saveT); flush(); S.meId = null; LS.set('me', null); S.prog = null; go('who'); return; }
  if (a === 'star') { toggleStar(b.dataset.id); const on = !!S.prog.w[b.dataset.id][4]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); return; }
  if (a === 'ltab') { S.lessonTab = b.dataset.t; route(); return; }
  if (a === 'flip') { S.flash.open = !S.flash.open; route(); if (S.flash.open) say(VBY[S.flash.order[S.flash.i]].es); return; }
  if (a === 'fnext') { const id = S.flash.order[S.flash.i]; if (b.dataset.ok === '1') { if (!S.prog.w[id]) mark(id, true); } else mark(id, false); save(); S.flash.i++; S.flash.open = false; route(); return; }
  if (a === 'freset') { S.flash = null; route(); return; }
  if (a === 'lquiz') { const l = LBY[b.dataset.id]; buildQuiz({ title: `בוחן · ${l.he}`, lids: [l.id], n: 10, kind: 'lesson', id: l.id }); return; }
  if (a === 'gquiz') { const l = LBY[b.dataset.id]; buildQuiz({ title: `השלמה · ${l.he}`, lids: [l.id], onlyGram: 1, kind: 'gram', id: l.id }); return; }
  if (a === 'exam') { const [lv, part] = b.dataset.id.split('-'); const lids = L.filter(l => l.id[0] === lv && (part === 'fin' || l.n <= 7)).map(l => l.id); buildQuiz({ title: b.textContent.split('·')[0].trim(), lids, n: part === 'fin' ? 25 : 20, gram: .35, kind: 'exam', id: b.dataset.id }); return; }
  if (a === 'quick') { const done = doneLessons(S.prog); const lids = done.length ? done : [nextLesson()?.id || 'b1']; buildQuiz({ title: 'בוחן מהיר', lids, n: 8, kind: 'quick' }); return; }
  if (a === 'practice') { const ids = dueWords().slice(0, isKid() ? 6 : 12); if (ids.length) buildQuiz({ title: 'חזרה על מילים', lids: [], words: ids, n: ids.length, gram: 0, kind: 'review' }); return; }
  if (a === 'hard') { const ids = needWords().slice(0, isKid() ? 6 : 12); if (ids.length) buildQuiz({ title: 'המילים הקשות', lids: [], words: ids, n: ids.length, gram: 0, kind: 'review' }); return; }
  if (a === 'opt') { const z = S.quiz, q = z.qs[z.i], i = +b.dataset.i; answer(q.opts[i] === q.ans, { i }); return; }
  if (a === 'qnext') { S.quiz.i++; S.quiz.answered = null; route(); const q = S.quiz.qs[S.quiz.i]; if (q?.listen) say(q.es); return; }
  if (a === 'qagain') { const z = S.quiz; const lids = z.qs.map(q => q.w ? VBY[q.w].lid : q.g.split(':')[0]); if (z.kind === 'review') buildQuiz({ title: z.title, lids: [], words: z.qs.map(q => q.w), n: z.qs.length, gram: 0, kind: 'review' }); else if (z.kind === 'gram') buildQuiz({ title: z.title, lids: [z.id], onlyGram: 1, kind: 'gram', id: z.id }); else buildQuiz({ title: z.title, lids: [...new Set(lids)], n: z.qs.length, kind: z.kind, id: z.id }); return; }
  if (a === 'qexit') { const z = S.quiz; S.quiz = null; go(z?.kind === 'lesson' || z?.kind === 'gram' ? 'lesson-' + z.id : 'home'); return; }
  if (a === 'bkcopy') { const all = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('esfam.') && !['esfam.me', 'esfam.code', 'esfam.linked'].includes(k)) all[k] = localStorage.getItem(k); } } catch {} const code = btoa(unescape(encodeURIComponent(JSON.stringify(all)))); navigator.clipboard?.writeText(code).then(() => { $('#bkmsg').textContent = 'הקוד הועתק. שלחו אותו לעצמכם (וואטסאפ / מייל) והדביקו בטלפון השני.'; }, () => { $('#bkin').value = code; $('#bkmsg').textContent = 'העתיקו את הקוד מהתיבה למטה.'; }); return; }
  if (a === 'bkload') { try { const all = JSON.parse(decodeURIComponent(escape(atob($('#bkin').value.trim())))); for (const [k, v] of Object.entries(all)) if (k.startsWith('esfam.')) localStorage.setItem(k, v); S.members = LS.get('members', S.members); S.events = LS.get('events', []); S.prog = LS.get('prog.' + S.meId, null) || emptyProg(); $('#bkmsg').textContent = 'השחזור הושלם ✓'; go('home'); } catch { $('#bkmsg').textContent = 'הקוד לא תקין. נסו להעתיק אותו שוב.'; } return; }
  if (a === 'sndcheck') { soundCheck(); return; }
  if (a === 'vtest') { say(b.dataset.v === '1' ? '¡Hola! Me llamo Pablo. Soy de Sevilla.' : '¡Hola! ¿Cómo te llamas? Yo me llamo Lucía.', { v: +b.dataset.v }); return; }
  if (a === 'sayline') { say(b.dataset.es, { v: +b.dataset.v }); return; }
  if (a === 'playall') { playAll(b.dataset.id); return; }
  if (a === 'hetog') { S.showHe = !S.showHe; route(); return; }
  if (a === 'golt') { S.lessonTab = 'talk'; S.quiz = null; go('lesson-' + b.dataset.id); return; }
  if (a === 'livego') { hush(); talkStart(b.dataset.id, b.dataset.r, true); return; }
  if (a === 'ppause') { S.paused = !S.paused; if (S.paused) hush(); if (S.talk && location.hash === '#talk') route(); else setPctl(S.playing); return; }
  if (a === 'pstop') { const id = S.playing; S.playTok = (S.playTok || 0) + 1; S.playing = null; S.paused = false; hush(); setPctl(id); document.querySelectorAll('#chat .bub').forEach(x => x.classList.remove('now')); return; }
  if (a === 'thint') { S.talk.hint = true; route(); return; }
  if (a === 'tlive') {
    const z = S.talk, dg = D[z.lid], ln = dg.l[z.i]; z.i++;
    (async () => { if (S.liveEcho) { route(); await speakLine(fill(ln[1], who(dg, z.role, true)), z.role === 'B' ? 1 : 0, () => S.talk === z); } if (S.talk === z) talkRun(); })();
    return;
  }
  if (a === 'talkgo') { hush(); talkStart(b.dataset.id, b.dataset.r); return; }
  if (a === 'talkexit') { const id = S.talk?.lid; S.talk = null; S.paused = false; hush(); S.lessonTab = 'talk'; go('lesson-' + id); return; }
  if (a === 'tmode') { S.talkMode = S.talk.mode = b.dataset.m; route(); return; }
  if (a === 'tpick') { const z = S.talk, dg = D[z.lid], v = z.opts[+b.dataset.i]; talkAnswer(talkCheck(dg.l[z.i], who(dg, z.role, true), v, 1), v); return; }
  if (a === 'ttile') { S.talk.picked.push(+b.dataset.i); route(); return; }
  if (a === 'tunpick') { S.talk.picked.splice(+b.dataset.k, 1); route(); return; }
  if (a === 'tclear') { S.talk.picked = []; route(); return; }
  if (a === 'tcheck') { const z = S.talk, dg = D[z.lid], v = z.picked.map(i => z.tiles[i]).join(' '); talkAnswer(talkCheck(dg.l[z.i], who(dg, z.role, true), v, 1), v); return; }
  if (a === 'tmic') { talkMic(); return; }
  if (a === 'tretry') { S.talk.answered = null; S.talk.picked = []; S.talk.opts = null; route(); return; }
  if (a === 'tnext') { S.talk.i++; talkRun(); return; }
  if (a === 'more') { S.dictN += 100; $('#dres').innerHTML = dictRows(); return; }
  if (a === 'delev') { const id = b.dataset.id; S.events = S.events.filter(x => x.id !== id); LS.set('events', S.events); S.db?.doc('events/' + id).delete().catch(() => {}); route(); return; }
});
document.addEventListener('change', e => {
  const id = e.target.id;
  if (id === 'lecho') { S.liveEcho = e.target.checked; LS.set('liveEcho', S.liveEcho); return; }
  if (id === 'va' || id === 'vb' || id === 'vr') {
    if (id === 'vr') VS.rate = +e.target.value;
    else if (esVoices.length) VS[id === 'va' ? 'a' : 'b'] = e.target.value;
    else VS[id === 'va' ? 'ta' : 'tb'] = e.target.value;
    LS.set('voice', VS); say(id === 'vb' ? 'Me llamo Pablo.' : 'Me llamo Lucía.', { v: id === 'vb' ? 1 : 0 }); return;
  } if (e.target.id === 'df') { S.dictF = e.target.value; S.dictN = 60; $('#dres').innerHTML = dictRows(); } });
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'talkform') { const z = S.talk, dg = D[z.lid], v = $('#tans').value; if (!v.trim()) return; talkAnswer(talkCheck(dg.l[z.i], who(dg, z.role, true), v, .8), v); return; }
  if (f.id === 'tform') { const z = S.quiz, q = z.qs[z.i], val = $('#ans').value; if (!val.trim()) return; const ok = accepts(q.ans).includes(norm(val)) || accepts(q.ans).includes(stripArt(norm(val))); answer(ok, { val }); return; }
  if (f.id === 'linkf') {
    const code = $('#fcode').value.trim(), msg = $('#linkmsg'), btn = f.querySelector('button'); btn.disabled = true; msg.textContent = 'מתחבר…';
    try { await cloudCall({ op: 'all' }, code); }
    catch (err) { btn.disabled = false; msg.textContent = err.status === 401 ? 'הקוד לא נכון. בדקו ונסו שוב.' : err.status === 429 ? 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.' : 'אין חיבור כרגע. נסו שוב.'; return; }
    CL.code = code; CL.msg = ''; LS.set('code', code); cloudOn(); await cloudSync(); document.activeElement?.blur?.(); route(); return;
  }
  if (f.id === 'addm') { const name = $('#nm').value.trim(); if (!name) return; const m = { id: 'm' + Date.now().toString(36), name, role: $('#nr').value, birthday: $('#nb').value || '', order: S.members.length + 1, start: today() }; await saveMember(m); S.meId = m.id; LS.set('me', m.id); S.prog = emptyProg(); go('home'); return; }
  if (f.id === 'prof') { const m = { ...me(), name: $('#pn').value.trim() || me().name, role: $('#pr').value, listen: $('#pl').checked, birthday: $('#pb').value, nameEs: $('#pne').value.trim(), gender: $('#pg').value, age: $('#pa').value ? +$('#pa').value : '', from: $('#pf').value.trim() || 'Israel', goal1: $('#g1').value, goal2: $('#g2').value }; await saveMember(m); go('home'); return; }
  if (f.id === 'addev') { const ev = { title: $('#et').value.trim(), date: $('#ed').value, es: $('#ees').value.trim(), note: $('#en').value.trim(), yearly: $('#ey').checked, by: me().name, ts: Date.now() }; if (!ev.title || !ev.date) return; const id = 'e' + Date.now().toString(36), rec = { id, ...ev }; S.events.push(rec); LS.set('events', S.events); if (S.db) { try { await S.db.doc('events/' + id).set(ev); } catch { rec.pend = 1; LS.set('events', S.events); } } f.reset(); route(); return; }
});

// ---------- שמירת מצב בין גרסאות ----------
function hot() { window.claude?.hot?.snapshot?.(() => ({ quiz: S.quiz, tab: S.lessonTab, talk: S.talk })); }
function start(d) { if (d?.talk) S.talk = d.talk; if (d?.quiz) S.quiz = d.quiz; if (d?.tab) S.lessonTab = d.tab; initDb(); route(); }
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
