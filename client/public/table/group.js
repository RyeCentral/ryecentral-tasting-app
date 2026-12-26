/* Group blind tasting in a phone browser: host and guests. All the rules live on the server (0002_group_tastings.sql);
   this page shows what the server says and keeps a guest's answers on the phone until the server has them. */
{
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const bar = $('#bar'), m = $('#m'), ft = $('#ft'), sheet = $('#sheet');
const L = (n) => 'ABCDEFGH'[n - 1], names = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const STEPS = [['nose', 'Nose'], ['palate', 'Palate'], ['sliders', 'Flavor'], ['score', 'Score']];
// One guide for now. The words are shared and each voice has its own folder of recordings, so another voice is a new entry in guides.json.
const GUIDE = GUIDES[0], FIRST = GUIDE.name.split(' ')[0];
const line = (k, pos) => (pos > 1 && LINES[k + pos] ? k + pos : k);

/* ---------- this phone's memory ---------- */
const LS = 'rc-group';
let mem = { host: null, guest: null, drafts: {}, talk: true, saved: {} };
try { mem = { ...mem, ...JSON.parse(localStorage.getItem(LS)) }; } catch { /* first visit, or storage is off */ }
const keep = () => { try { localStorage.setItem(LS, JSON.stringify(mem)); } catch { /* private window: works until it is closed */ } };
const newKey = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- inside the RyeCentral app ---------- */
// The app shows this same page from its own files. There, a glass's scores go into My ryes and links use the web address.
const APP = !!window.GT.app, SITE = window.GT.site || '';
const asked = {}; let seq = 0;
window.RC_NATIVE = (v) => { const w = asked[v.id]; if (w) { delete asked[v.id]; w[v.error ? 1 : 0](v.value); } };
const native = (op, arg) => new Promise((ok, no) => { if (!window.ReactNativeWebView) return no(new Error('no app')); const id = ++seq; asked[id] = [ok, no]; window.ReactNativeWebView.postMessage(JSON.stringify({ id, op, arg })); });

/* ---------- server ---------- */
const SAY = {
  code: 'That code doesn’t match a tasting. Check the letters with your host.', busy: 'Too many tries from here. Wait a while, then try again.', over: 'That tasting has finished.',
  name: 'Add a name, up to 24 letters.', full: 'This tasting is full. It holds 30 guests.', taken: 'Someone here already has that name. Add an initial, or get back in below if it’s you.',
  pin: 'That number didn’t work. Ask your host for a new one.', bottles: 'Choose 1 to 8 different bottles.', order: 'That can’t happen yet. The screen has been brought up to date.', shown: 'A glass has been revealed, so answers stay locked.',
};
const off = new Error('offline');
async function rpc(fn, args) {
  let r;
  try { r = await fetch(`${window.GT.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: window.GT.key }, body: JSON.stringify(args), signal: AbortSignal.timeout(12000) }); } catch { net(false); throw off; }
  if (!r.ok) { net(false); throw off; }
  const o = await r.json(); net(true); return o;
}
const net = (ok) => { $('#net').hidden = ok; };

/* ---------- drawing ---------- */
let shown = '', tt;
// Draws only when something on the screen changed, so a slider or a text box is never pulled from under a finger.
function draw(key, top, body, foot, bind) {
  if (key === shown) return;
  const same = shown.split('|')[0] === key.split('|')[0], y = m.scrollTop; shown = key;
  bar.innerHTML = top; m.innerHTML = body; ft.innerHTML = foot; m.scrollTop = same ? y : 0; bind?.();
}
function toast(t) { const e = $('#toast'); (sheet.open ? sheet : document.body).append(e); e.textContent = t; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 3400); }
const top = (title, right = '') => `<div class="brow">${APP ? `<a class="ib hm" href="../index.html" aria-label="Back to RyeCentral">${IC(P.back)}</a>` : '<img src="logo.webp" alt="">'}<b class="one">${esc(title)}</b>${right}</div>`;
const pic = (id, c = 'pic') => `<img class="${c}" src="${SITE}h/${id}.webp" alt="" loading="lazy">`;
const on = (q, f, r) => { const e = $(q, r); if (e) e.onclick = f; };
function ask(html, bind) { sheet.innerHTML = `<div class="in">${html}</div>`; if (!sheet.open) sheet.showModal(); on('[data-x]', () => sheet.close(), sheet); bind?.(); }
sheet.addEventListener('close', () => { document.body.append($('#toast')); sheet.innerHTML = ''; open = null; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
const busy = async (b, f) => { if (b.disabled) return; b.disabled = true; try { await f(); } catch (e) { if (e !== off) throw e; toast('No connection. Try again in a moment.'); } finally { b.disabled = false; } };

/* ---------- finding the way in ---------- */
let mode = '', st = null, gen = 0, open = null;
const param = () => (new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const PAGE = window.GT.page || location.origin + location.pathname, link = (c) => `${PAGE}?c=${c}`;
const goTo = (hash, c) => { history.pushState(null, '', `${location.pathname}${c ? `?c=${c}` : ''}${hash}`); boot(); };
function boot() {
  const c = param(); st = null; shown = ''; gen++; pos = 0; step = 0; edit = false; known = {}; hs = 0; peek = false; if (sheet.open) sheet.close(); stop();
  if (location.hash === '#new') { mode = 'new'; return create(); }
  if (location.hash === '#host' && mem.host) mode = 'host';
  else if (mem.guest && (!c || c === mem.guest.code)) mode = 'guest';
  else if (c) { mode = 'join'; return join(c); }
  else { mode = 'home'; return home(); }
  draw('wait', top('Blind rye tasting'), '<p class="wait">Setting the table…</p>', ''); tick();
}
window.addEventListener('popstate', boot);

function home() {
  draw('home', top('Blind rye tasting'), `<section><h1>Join a tasting</h1><p class="lead">Point your phone’s camera at the host’s QR code, or type the event code.</p>
    <form id="f"><label class="f" for="c">Event code</label><input type="text" id="c" class="code" maxlength="7" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="6 letters and numbers"><p class="err" id="e" role="alert"></p><button class="btn w" style="margin-top:14px">Find the tasting</button></form>
    <div class="or">or</div><button class="btn out w" id="n">Host a tasting</button>${mem.host ? `<button class="btn txt w" id="h">Go back to hosting ${esc(mem.host.name)}</button>` : ''}</section>`, '', () => {
    $('#f').onsubmit = (e) => { e.preventDefault(); const c = $('#c').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 6) { $('#e').textContent = 'An event code has 6 letters and numbers.'; return; } goTo('', c); };
    on('#n', () => goTo('#new')); on('#h', () => goTo('#host'));
  });
}

async function join(c) {
  draw('wait', top('Blind rye tasting'), '<p class="wait">Finding your tasting…</p>', '');
  let e; try { e = await rpc('gt_peek', { p_code: c }); } catch { if (mode === 'join') setTimeout(() => mode === 'join' && param() === c && join(c), 2500); return; }
  if (mode !== 'join') return;
  if (e.error || e.state === 'done') { home(); $('#e').textContent = SAY[e.error || 'over']; return; }
  const key = newKey();
  draw('join', top(e.name, `<span class="cd">${esc(e.code)}</span>`), `<section><p class="eyb">Hosted by ${esc(e.host)}</p><h1>What should the table call you?</h1><p class="lead">A first name is all you need. No email, no password, nothing to install.</p>
    <form id="f"><label class="f" for="n">First name</label><input type="text" id="n" maxlength="24" autocomplete="given-name"><label class="ck1"><input type="checkbox" id="a">I’m 21 or older</label><p class="err" id="e" role="alert"></p><button class="btn w" style="margin-top:12px">Join the tasting</button></form>
    <div class="or">or</div><button class="btn txt w" id="b">I already joined, on another phone or page</button>
    <form id="g" hidden><p class="lead">Ask ${esc(e.host)} to tap your name on their phone and read you the 6-digit number.</p><label class="f" for="p">Your number</label><input type="text" id="p" class="code" inputmode="numeric" maxlength="6" autocomplete="off"><p class="err" id="e2" role="alert"></p><button class="btn w" style="margin-top:12px">Get back in</button></form></section>`, '', () => {
    const enter = (o, el) => { if (o.error) { $(el).textContent = SAY[o.error] || 'That didn’t work. Try again.'; return; } mem.guest = { key, code: e.code, name: o.me.name }; keep(); boot(); };
    $('#f').onsubmit = (v) => { v.preventDefault(); const n = $('#n').value.trim(); if (!n) { $('#e').textContent = 'Add your first name.'; return; } if (!$('#a').checked) { $('#e').textContent = 'Tastings are for people 21 or older.'; return; } busy($('#f button'), async () => enter(await rpc('gt_join', { p_code: e.code, p_key: key, p_name: n }), '#e')); };
    $('#g').onsubmit = (v) => { v.preventDefault(); busy($('#g button'), async () => enter(await rpc('gt_back', { p_code: e.code, p_key: key, p_pin: $('#p').value.trim() }), '#e2')); };
    on('#b', () => { $('#g').hidden = false; $('#b').hidden = true; $('#p').focus(); });
  });
}

/* ---------- keeping up with the server ---------- */
let timer;
async function tick() {
  clearTimeout(timer);
  if (mode !== 'host' && mode !== 'guest') return;
  const g = gen, me = mode;
  if (!document.hidden) try {
    if (me === 'guest') await send();
    const o = await rpc('gt_state', { p_key: mem[me].key });
    if (g === gen) take(o);
  } catch (e) { if (e !== off) throw e; }
  if (me === mode) { clearTimeout(timer); timer = setTimeout(tick, st?.state === 'done' ? 15000 : 2500); }
}
['online', 'pageshow'].forEach((e) => window.addEventListener(e, () => { if (!document.hidden && st) { tick(); awake(); } }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && st) { tick(); awake(); } });
let lockd = null; const awake = async () => { try { if (navigator.wakeLock && (!lockd || lockd.released)) lockd = await navigator.wakeLock.request('screen'); } catch { /* the phone may say no */ } };

function take(o) {
  if (o.error) {
    if (o.error !== 'gone' && o.error !== 'host') { toast(SAY[o.error] || 'That didn’t work. Try again.'); return false; }
    const was = mem[mode]; mem[mode] = null; keep(); history.replaceState(null, '', location.pathname); boot();
    toast(was ? 'This phone is no longer in that tasting.' : ''); return false;
  }
  if (!st) awake();
  st = o; if (mode === 'guest') guest(); else host();
  return true;
}

/* ---------- guest ---------- */
let pos = 0, step = 0, edit = false, known = {};
const drafts = () => (mem.drafts[mem.guest.code] ??= {});
const nice = { nose: [], palate: [], p: null, s: null, pg: null, guess: null, text: '' };
let sending = null, later;
const send = () => (sending ??= (async () => {
  for (const [k, d] of Object.entries(drafts())) {
    const p = st?.pours?.find((x) => x.pos === +k);
    if (d.sent || (p && p.state !== 'open')) continue;
    const seq = d.seq, o = await rpc('gt_answer', { p_key: mem.guest.key, p_pos: +k, p_data: d.d, p_done: d.done, p_seq: seq });
    if (o.ok && d.seq === seq) { d.sent = true; keep(); }
  }
})().finally(() => { sending = null; }));
function save(d, done = d.done) { d.done = done; d.sent = false; d.seq = Math.max(Date.now(), d.seq + 1); keep(); clearTimeout(later); later = setTimeout(() => send().catch(() => {}), 500); }

function guest() {
  const D = drafts();
  st.pours.forEach((p) => {
    const d = D[p.pos];
    if (!d || p.seq > d.seq) D[p.pos] = { d: { ...nice, ...p.answer }, done: p.done, seq: p.seq, sent: true };
    if (known[p.pos] === p.state) return;
    // A glass that was just poured or revealed comes to the front, unless they are still busy with another one.
    const cur = st.pours.find((x) => x.pos === pos), working = cur?.state === 'open' && (!D[pos]?.done || edit);
    if ((p.state === 'open' && !known[p.pos] && !working) || p.state === 'revealed') { if (known.on && p.state === 'open') toast(`Glass ${L(p.pos)} is poured.`); pos = p.pos; step = 0; edit = false; }
    known[p.pos] = p.state;
  });
  if (APP) st.pours.forEach((p) => {
    const k = st.code + p.pos, a = p.answer; if (!p.rye || a?.s == null || mem.saved[k]) return;
    mem.saved[k] = 1; // once only, so one they delete from My ryes stays deleted
    const nose = a.nose || [], palate = a.palate || [];
    native('save', { id: `tg${k}`, h: p.rye.h, name: null, s: a.s, p: a.p || null, nose, palate, notes: [...new Set([...nose, ...palate])], pg: a.pg || null, text: (a.text || '').trim(), at: Date.now(), blind: 1 }).catch(() => { delete mem.saved[k]; keep(); });
  });
  keep();
  if (st.state === 'done' && known.done !== 1) { known.done = 1; pos = 'end'; }
  known.on = 1; guestDraw();
}
const tabs = () => `<div class="gl" role="group" aria-label="Glasses">${st.pours.map((p) => { const d = drafts()[p.pos], t = p.state === 'revealed' ? 'open' : p.state === 'locked' ? 'locked' : d.done ? 'done' : 'now'; return `<button data-g="${p.pos}" aria-pressed="${p.pos === pos}" class="${p.pos === pos ? 'on ' : ''}${p.state === 'revealed' ? 'rv' : d.done ? 'ok' : ''}">${L(p.pos)}<small>${{ open: 'revealed', locked: 'locked', done: 'done', now: 'tasting' }[t]}</small></button>`; }).join('')}${Array.from({ length: st.count - st.pours.length }, (_, i) => `<button disabled>${L(st.pours.length + i + 1)}<small>to come</small></button>`).join('')}${st.board.length ? `<button data-g="end" aria-pressed="${pos === 'end'}" class="${pos === 'end' ? 'on' : ''}">★<small>results</small></button>` : ''}</div>`;
const face = (sub) => `<div class="nl"><img src="guides/${GUIDE.id}/face.webp" alt=""><b>${GUIDE.name}<small>${sub}</small></b></div>`;
const says = (k, all) => `${face('Your table guide')}<div class="say2">${all ? LINES[k].map((x) => `<p>${esc(x)}</p>`).join('') : `<p class="cl">${esc(LINES[k].join(' '))}</p><button class="mo" data-mo>Read it all</button>`}</div>`;
const bindSays = () => on('[data-mo]', (e) => { const b = e.currentTarget, c = b.previousElementSibling.classList.toggle('cl'); b.textContent = c ? 'Read it all' : 'Show less'; });

function guestDraw() {
  const p = st.pours.find((x) => x.pos === pos), d = p && drafts()[pos], head = top(st.name, `<span class="cd">${esc(st.me.name)}</span>`) + (st.pours.length ? tabs() : '');
  const back = st.me.backup && st.state !== 'done' ? '<div class="warn"><b>You’re the backup host.</b> If the host’s phone gives out, you can run the tasting from here. You’ll see the bottles, so you’d come off the leaderboard.<br><button class="btn sm out" id="tk">Take over as host</button></div>' : '';
  const bind = () => { $$('[data-g]').forEach((b) => b.onclick = () => { pos = +b.dataset.g || 'end'; step = 0; edit = false; guestDraw(); }); bindSays(); on('#tk', takeover); };
  const tk = st.me.backup ? 'b' : '';
  if (pos === 'end') return draw(`end|${JSON.stringify([st.board, st.pours.map((x) => x.state), tk])}`, head, back + results(), '', bind);
  if (!p) return draw(`lobby|${JSON.stringify([st.guests, tk])}`, head, `<section><p class="eyb">You’re in</p><h1>${esc(st.host)} will pour when everyone’s ready</h1><p class="lead">${st.count} ${st.count === 1 ? 'glass' : 'glasses'} tonight. Keep this page open. If you leave it, scan the code again and you’ll be right back here.</p></section>${back}<div class="nlg">${says('welcome', true)}</div><section style="border:0"><h2>At the table</h2><div class="ppl">${st.guests.map((n) => `<span class="pp ok"><i></i>${esc(n)}</span>`).join('')}</div></section>`, '', bind);
  if (p.state === 'revealed') return draw(`card${pos}|${JSON.stringify([p.answer, p.group, tk, st.board.length])}`, head, lateNote(p, d) + back + card(p), '', bind);
  if (p.state === 'locked') return draw(`lock${pos}|${JSON.stringify([d.sent, tk, st.pours.map((x) => x.state)])}`, head, `${lateNote(p, d)}<div class="hush"><span class="ltr">${L(pos)}</span><h1>Answers are locked</h1><p>Nobody can change their mind now. Watch ${esc(st.host)}. The bottle shows here the moment it’s revealed.</p></div>${back}`, '', bind);
  if (d.done && !edit) {
    const more = st.pours.find((x) => x.state === 'open' && !drafts()[x.pos].done);
    return draw(`done${pos}|${JSON.stringify([d.sent, more?.pos, tk, st.pours.map((x) => [x.state, drafts()[x.pos].done])])}`, head, `<div class="hush"><span class="ltr">${L(pos)}</span><h1>Glass ${L(pos)} is in</h1><p>${d.sent ? 'Your host can see you’re finished.' : 'Saved on this phone. It’s on its way to the host.'} You gave it ${one(d.d.s)}.</p><p>${st.reveal === 'each' ? 'You can change it until your host locks the answers.' : 'You can change any glass until your host locks the answers.'}</p></div>${back}`,
      `<button class="btn out" id="ed">Change my answers</button>${more ? `<button class="btn" id="mo">Go to glass ${L(more.pos)}</button>` : ''}`, () => { bind(); on('#ed', () => { edit = true; step = 0; guestDraw(); }); on('#mo', () => { pos = more.pos; step = 0; guestDraw(); }); });
  }
  const k = STEPS[step][0];
  draw(`step${pos}${k}|${JSON.stringify([tk, st.pours.map((x) => [x.state, drafts()[x.pos].done])])}`, head, `<div class="nlg">${says(line(k, pos))}</div>${form(p, d, k)}${back}`,
    `${step ? '<button class="btn out back" id="bk">Back</button>' : ''}<button class="btn" id="nx">${step < 3 ? `Next: ${STEPS[step + 1][1].toLowerCase()}` : `Send glass ${L(pos)}`}</button>`, () => { bind(); fill(p, d, k);
      on('#bk', () => { step--; guestDraw(); });
      on('#nx', () => { if (k === 'sliders' && !d.d.p) { d.d.p = Array(8).fill(5); save(d); } if (step < 3) { step++; guestDraw(); return; } if (d.d.s == null) { toast('Set your score first.'); return; } edit = false; save(d, true); send().catch(() => {}).then(() => st && mode === 'guest' && guestDraw()); guestDraw(); });
    });
}
const lateNote = (p, d) => (d && !d.sent && d.seq > p.seq ? `<div class="warn">Your last changes to glass ${L(p.pos)} didn’t arrive before the lock.${p.state === 'locked' ? ` They’re safe on this phone. Ask ${esc(st.host)} to tap “Let late answers in”.` : ' They don’t count for points.'}</div>` : '');

function form(p, d, k) {
  if (k === 'nose' || k === 'palate') { const lim = p[k + 'Limit']; return `<div class="tcd"><h3>${k === 'nose' ? 'What do you smell?' : 'What do you taste?'}</h3><p class="cn" id="ct"></p><div class="chips">${p[k + 'Pills'].map((n) => `<button class="chip" data-n="${esc(n)}">${icon(n)}${esc(n)}</button>`).join('')}</div><p class="tip">Wrong picks cost a little, so leave out what you’re not sure of. Pick up to ${lim}.</p></div>`; }
  if (k === 'sliders') return `<div class="tcd">${AX.map((a, i) => `<label class="sl"><span>${a}<small>${ENDS[i][0]} to ${ENDS[i][1].toLowerCase()}</small></span><b></b><input type="range" class="rg" min="1" max="10" step="1" data-a="${i}" aria-label="${a}, 1 to 10"></label>`).join('')}</div>`;
  return `<div class="tcd"><h3>How much did you enjoy it?</h3><div class="sc"><button class="circ out" data-st="-1" aria-label="Lower by 0.1">${IC(P.minus)}</button><output id="so"></output><button class="circ out" data-st="1" aria-label="Raise by 0.1">${IC(P.plus)}</button></div><input type="range" class="rg" id="sr" min="1" max="5" step="0.1" aria-label="Your score out of 5"><p class="cn" style="margin-top:8px">1 to 5. This is about you, not about being right.</p></div>
    <div class="tcd"><label class="f" for="pg" style="margin-top:0">What does the bottle cost?</label><div class="mny"><input type="text" id="pg" inputmode="decimal" maxlength="7" autocomplete="off"></div><label class="f" for="gs">Which bottle is it?</label><select id="gs"><option value="">No idea yet</option>${st.options.map((o) => `<option value="${o.id}">${esc(o.t)}</option>`).join('')}</select><p class="cn" style="margin:8px 0 0">Listed by name, not in the order they’re poured.</p></div>
    <div class="tcd"><label class="f" for="tx" style="margin-top:0">Your own words <span style="font-weight:400;color:var(--soft)">if you like</span></label><textarea id="tx" maxlength="600" placeholder="What did you think of it?"></textarea></div>`;
}
function fill(p, d, k) {
  const v = d.d;
  if (k === 'nose' || k === 'palate') { const lim = p[k + 'Limit'], show = () => { $('#ct').textContent = `${v[k].length} of up to ${lim} picked`; $$('[data-n]').forEach((b) => { const y = v[k].includes(b.dataset.n); b.classList.toggle('on', y); b.setAttribute('aria-pressed', y); }); };
    $$('[data-n]').forEach((b) => b.onclick = () => { const n = b.dataset.n; if (v[k].includes(n)) v[k] = v[k].filter((x) => x !== n); else if (v[k].length >= lim) { toast(`Pick up to ${lim}. Tap one to take it off first.`); return; } else v[k] = [...v[k], n]; save(d); show(); }); show(); }
  if (k === 'sliders') $$('[data-a]').forEach((e) => { const i = +e.dataset.a, b = e.previousElementSibling; e.value = v.p?.[i] ?? 5; b.textContent = `${e.value}/10`; e.oninput = () => { v.p = v.p || Array(8).fill(5); v.p[i] = +e.value; b.textContent = `${e.value}/10`; save(d); }; });
  if (k === 'score') { const r = $('#sr'), o = $('#so'), set = (x) => { v.s = Math.round(Math.min(5, Math.max(1, x)) * 10) / 10; r.value = v.s; o.textContent = one(v.s); save(d); };
    r.value = v.s ?? 3; o.textContent = v.s == null ? '–' : one(v.s); r.oninput = r.onclick = () => set(+r.value); $$('[data-st]').forEach((b) => b.onclick = () => set((v.s ?? 3) + b.dataset.st * 0.1));
    $('#pg').value = v.pg ?? ''; $('#pg').oninput = (e) => { const t = e.target.value = e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'); v.pg = +t || null; save(d); };
    $('#gs').value = v.guess ?? ''; $('#gs').onchange = (e) => { v.guess = e.target.value === '' ? null : +e.target.value; save(d); };
    $('#tx').value = v.text; $('#tx').oninput = (e) => { v.text = e.target.value; save(d); }; }
}
const takeover = () => ask('<h2 id="shT">Take over as host?</h2><p class="lead">Do this if the host’s phone has stopped working. You’ll see every bottle, and you come off the leaderboard.</p><button class="btn" id="y">Take over</button><button class="btn out" data-x>Not now</button>', () => on('#y', (e) => busy(e.currentTarget, async () => {
  const key = newKey(), o = await rpc('gt_takeover', { p_key: mem.guest.key, p_new: key }); if (o.error) { toast('The host has chosen someone else as backup.'); return; }
  mem.host = { key, code: o.code, name: o.name }; keep(); goTo('#host');
})));

/* ---------- a revealed glass, and the night's results ---------- */
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const nts = (r, a, k) => { const mine = a?.[k] || []; return `<div class="nts">${r[k].map((n) => `<span class="nt${mine.includes(n) ? ' ok' : ''}">${icon(n)}${esc(n)}</span>`).join('')}${mine.filter((n) => !r[k].includes(n)).map((n) => `<span class="nt ms">${icon(n)}${esc(n)}</span>`).join('')}${r[k].length ? '' : '<span class="cn">No community notes recorded for this one yet.</span>'}</div>`; };
function card(p) {
  const r = p.rye, a = p.answer, g = p.group.filter((x) => x.s != null), t = g.length ? mean(g.map((x) => x.s)) : null, guestCard = st.role === 'guest';
  const MAX = { nose: ['Nose notes', 20], palate: ['Palate notes', 20], profile: ['Flavor sliders', 30], price: ['Price', 10], bottle: ['Bottle', 15], score: ['Close to the community’s score', 5] };
  return `<section><div class="rvh"><div class="pan">${pic(r.id, 'bi')}</div><div><p class="eyb">Glass ${L(p.pos)} was</p><h1>${esc(r.t)}</h1><div class="big">${one(r.s)}</div><p class="cn" style="margin:2px 0 0">community score, ${r.n.toLocaleString()} ratings</p>${price(r) ? `<p style="margin-top:8px;color:var(--gold);font-weight:600">${price(r)}</p>` : ''}</div></div>
    <div class="stats">${guestCard ? `<div><b>${a?.s != null ? one(a.s) : '–'}</b>you</div>` : ''}<div><b>${t != null ? one(t) : '–'}</b>this table</div><div><b>${one(r.s)}</b>community</div>${guestCard ? '' : `<div><b>${p.group.filter((x) => x.right).length}</b>named it</div>`}</div></section>
    ${p.points ? `<section><div class="hrow"><h2>Your points</h2><b style="color:var(--gold);font-size:20px">${p.points.total} / 100</b></div><div class="pts">${Object.entries(MAX).map(([k, [n, x]]) => `<div><span>${n}</span><span class="tk"><i style="width:${p.points[k] / x * 100}%"></i></span><b>${p.points[k]}/${x}</b></div>`).join('')}</div>${a?.guess != null && !p.points.bottle ? `<p class="cn" style="margin:8px 0 0">You said ${esc(st.options.find((o) => o.id === a.guess)?.t)}.</p>` : ''}${a?.pg ? `<p class="cn" style="margin:6px 0 0">Your price: $${a.pg}.</p>` : ''}</section>` : guestCard ? '<section><p class="soft">You didn’t send answers for this glass.</p></section>' : ''}
    <section><h2>Nose</h2><p class="cn" style="margin:2px 0 0">What the community finds${guestCard ? '. Gold means you found it too, crossed out means you picked it and they don’t' : ''}.</p>${nts(r, a, 'nose')}<h2 style="margin-top:18px">Palate</h2>${nts(r, a, 'palate')}</section>
    <section><h2>Flavor profile</h2><div class="fbs">${AX.map((_, i) => `<div class="fb"><span>${SHORT[i]}</span><span class="tk"><i style="width:${r.p[i] * 10}%"></i>${a?.p ? `<u style="left:${a.p[i] * 10}%"></u>` : ''}</span><b>${r.p[i]}</b></div>`).join('')}</div>${a?.p ? '<div class="key" style="display:flex;gap:14px;margin-top:8px"><span><i></i> Community</span><span><i class="y"></i> You</span></div>' : ''}</section>
    ${g.length ? `<section><h2>Around the table</h2>${p.group.map((x) => `<div class="lb1" style="grid-template-columns:1fr auto auto"><span style="color:var(--ink)">${esc(x.name)}</span><small>${x.right ? 'named the bottle' : ''}</small><b>${x.s != null ? one(x.s) : '–'}</b></div>`).join('')}</section>` : ''}`;
}
const boardHtml = () => { let last = null, rk = 0; return `<section><h2>Leaderboard</h2>${st.state === 'done' ? '' : '<p class="cn" style="margin:2px 0 0">Counts only the glasses revealed so far.</p>'}${st.board.map((x, i) => { if (x.points !== last) rk = i + 1; last = x.points; return `<div class="lb1${x.id === st.me?.id ? ' you' : ''}"><span>${rk}</span><span class="one">${esc(x.name)}</span><small>${x.bottles ? `${x.bottles} named` : ''}</small><b>${x.points}</b></div>`; }).join('')}</section>`; };
function results() {
  const had = st.pours.filter((p) => p.rye && p.answer?.s != null).sort((a, b) => b.answer.s - a.answer.s); let h = '';
  if (had.length) {
    const best = had[0], also = had.filter((p) => p.answer.s === best.answer.s), ms = mean(had.map((p) => p.answer.s)), out = [];
    // Which flavors went up when their score went up. Needs three glasses to mean anything at all.
    if (had.length > 2) { const lean = AX.map((_, i) => { const mp = mean(had.map((p) => p.rye.p[i])); return [had.reduce((n, p) => n + (p.answer.s - ms) * (p.rye.p[i] - mp), 0), i]; }).filter((x) => x[0] > 0.3).sort((a, b) => b[0] - a[0]).slice(0, 2).map((x) => ['sweetness', 'rye spice', 'herbs and mint', 'fruit', 'oak and vanilla', 'body', 'heat', 'a long finish'][x[1]]); if (lean.length) out.push(`Tonight you scored a glass higher when it had more ${names(lean)}.`); }
    const pr = had.filter((p) => p.rye.lo); if (pr.length > 1) { const dear = [...pr].sort((a, b) => b.rye.lo - a.rye.lo)[0]; if (also.includes(dear)) out.push('Your favorite was also the most expensive bottle on the table.'); else if (best.rye.lo) out.push(`Your favorite costs about $${Math.round(best.rye.lo)}. The most expensive bottle, ${esc(dear.rye.t)}, starts at about $${Math.round(dear.rye.lo)}, and you gave it ${one(dear.answer.s)}.`); }
    h = `<section><p class="eyb">What you like when you can’t see the label</p><h1>${also.length > 1 ? names(also.map((p) => esc(p.rye.t))) : esc(best.rye.t)}</h1><p class="lead">You gave ${also.length > 1 ? 'each of them' : 'it'} ${one(best.answer.s)} without knowing what it was. ${out.join(' ')}</p>${had.map((p) => `<button class="br2 hit" data-g="${p.pos}">${pic(p.rye.id)}<span><small>Glass ${L(p.pos)}</small>${esc(p.rye.t)}</span><span style="text-align:right"><b style="color:var(--gold)">${one(p.answer.s)}</b><small>community ${one(p.rye.s)}</small></span></button>`).join('')}</section>`;
  }
  return h + boardHtml() + (st.state === 'done' ? `<section><p class="lead">Thanks for tasting with ${esc(st.host)}. ${APP ? 'Your scores and notes are in My ryes. ' : ''}You can come back to this page for 90 days, then the tasting is deleted.</p><button class="btn out w" style="margin-top:12px" data-lv>Leave this tasting</button></section>` : '');
}
m.addEventListener('click', (e) => { if (e.target.closest('[data-lv]')) { mem[mode] = null; keep(); goTo(''); } });

/* ---------- setting one up ---------- */
let mk = null;
function create() {
  mk = mk || { name: '', host: '', ryes: [], reveal: 'end', adult: false, key: newKey() };
  draw('new', top('Host a tasting'), `<section><h1>Set up your blind tasting</h1><p class="lead">You pour and run it from this phone. Your guests see letters, never names.</p>
    <label class="f" for="hn">Your first name</label><input type="text" id="hn" maxlength="24" autocomplete="given-name"><label class="f" for="en">Name of the tasting</label><input type="text" id="en" maxlength="60" placeholder="Blind rye tasting" autocomplete="off"></section>
    <section><h2>Bottles, in pouring order</h2><p class="cn" style="margin:2px 0 8px">1 to 8 ryes. Glass A is the first one you add.</p><div id="bl"></div><input type="search" id="bq" placeholder="Find a rye by name" aria-label="Find a rye by name" autocomplete="off"><div id="br"></div></section>
    <section><h2 style="margin-bottom:10px">When do you turn the bottles over?</h2><div class="opt"><label><input type="radio" name="rv" value="end"><span>At the end<small>Everyone tastes every glass first, then you reveal them one by one. Best for a contest.</small></span></label><label><input type="radio" name="rv" value="each"><span>After each glass<small>Taste, lock, reveal, then pour the next. The last glasses get easier to guess.</small></span></label></div>
    <label class="ck1"><input type="checkbox" id="ad">Everyone at the table is 21 or older</label><p class="err" id="e" role="alert"></p></section>`, '<button class="btn out back" id="cn">Cancel</button><button class="btn" id="go">Create the tasting</button>', () => {
    $('#hn').value = mk.host; $('#en').value = mk.name; $('#ad').checked = mk.adult; $(`[name=rv][value=${mk.reveal}]`).checked = true;
    $('#hn').oninput = (e) => { mk.host = e.target.value; }; $('#en').oninput = (e) => { mk.name = e.target.value; }; $('#ad').onchange = (e) => { mk.adult = e.target.checked; }; $$('[name=rv]').forEach((r) => r.onchange = () => { mk.reveal = r.value; });
    const list = () => { $('#bl').innerHTML = mk.ryes.map((id, i) => `<div class="br2"><span class="ltr">${L(i + 1)}</span>${pic(id)}<span>${esc(RYES[id].t)}</span><span class="ibs">${i ? `<button class="ib" data-up="${i}" aria-label="Pour ${esc(RYES[id].t)} earlier">${IC('<path d="M12 19V5M6 11l6-6 6 6"/>')}</button>` : ''}<button class="ib" data-rm="${i}" aria-label="Remove ${esc(RYES[id].t)}">${IC(P.x)}</button></span></div>`).join('') + (mk.ryes.length ? '<div style="height:12px"></div>' : ''); $('#bq').hidden = mk.ryes.length >= 8;
      $$('[data-up]').forEach((b) => b.onclick = () => { const i = +b.dataset.up; [mk.ryes[i - 1], mk.ryes[i]] = [mk.ryes[i], mk.ryes[i - 1]]; list(); }); $$('[data-rm]').forEach((b) => b.onclick = () => { mk.ryes.splice(+b.dataset.rm, 1); list(); find(); }); };
    const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
    const find = () => { const w = plain($('#bq').value).split(' ').filter(Boolean), hit = w.length ? RYES.filter((r) => !mk.ryes.includes(r.id) && w.every((x) => plain(`${r.b} ${r.t}`).includes(x))).slice(0, 8) : [];
      $('#br').innerHTML = hit.map((r) => `<button class="br2 hit" data-ad="${r.id}">${pic(r.id)}<span>${esc(r.t)}<small>${esc(r.b)}</small></span><span style="color:var(--or);font-weight:600;font-size:14px">Add</span></button>`).join('') || (w.length ? '<p class="cn" style="margin-top:10px">No rye by that name among the 195 RyeCentral has reviewed.</p>' : '');
      $$('[data-ad]').forEach((b) => b.onclick = () => { if (mk.ryes.length < 8) mk.ryes.push(+b.dataset.ad); $('#bq').value = ''; list(); find(); }); };
    $('#bq').oninput = find; list();
    on('#cn', () => goTo(''));
    on('#go', (e) => { const t = !mk.host.trim() ? 'Add your first name.' : !mk.ryes.length ? 'Add at least one bottle.' : !mk.adult ? 'Tastings are for people 21 or older.' : ''; $('#e').textContent = t; if (t) { $('#e').scrollIntoView({ block: 'center' }); toast(t); return; }
      busy(e.currentTarget, async () => { const o = await rpc('gt_create', { p_key: mk.key, p_name: mk.name, p_host: mk.host, p_ryes: mk.ryes, p_reveal: mk.reveal }); if (o.error) { $('#e').textContent = SAY[o.error] || 'That didn’t work. Try again.'; toast($('#e').textContent); return; } mem.host = { key: mk.key, code: o.code, name: o.name }; mk = null; keep(); goTo('#host'); }); });
  });
}

/* ---------- host ---------- */
const au = new Audio(); let clip = null, peek = false, hs = 0, playing = false;
const stop = () => { au.pause(); clip = null; playing = false; };
const redraw = () => { if (mode === 'host' && st) host(); };
au.onplay = () => { playing = true; redraw(); }; au.onpause = () => { playing = false; redraw(); };
const start = (k) => { if (k !== clip) { clip = k; au.src = `guides/${GUIDE.id}/${k}.mp3`; } au.play().catch((e) => { if (e.name === 'AbortError') return; playing = false; toast('That line didn’t load. Read it out from the screen, or try again.'); redraw(); }); redraw(); };
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
au.ontimeupdate = au.onloadedmetadata = () => { const p = $('#pg1'); if (p) { p.style.width = `${au.duration ? au.currentTime / au.duration * 100 : 0}%`; $('#tm').textContent = au.duration ? mmss(au.duration - au.currentTime) : ''; } };
const act = async (p_do, p_pos = null, p_guest = null) => { gen++; const o = await rpc('gt_host', { p_key: mem.host.key, p_do, p_pos, p_guest }); gen++; if (o.error === 'order' || o.error === 'shown') { toast(SAY[o.error]); tick(); return false; } return take(o); };
const guestsFor = (p) => ({ ok: st.guests.filter((g) => g.done.includes(p)), no: st.guests.filter((g) => !g.done.includes(p) && !g.hosting) });

function host() {
  const o = st.pours.filter((p) => p.state === 'open'), lk = st.pours.filter((p) => p.state === 'locked'), rv = st.pours.filter((p) => p.state === 'revealed'), wait = st.pours.filter((p) => p.state === 'wait');
  const cur = o.at(-1), each = st.reveal === 'each', lobby = st.state === 'lobby', done = st.state === 'done', N = st.pours.length;
  if (![0, 'end'].includes(hs) && !rv.some((p) => p.pos === hs)) hs = 0;
  const gs = st.guests.map((g) => ({ ...g, away: g.away > 25 }));
  // The table guide: only the lines that fit this moment.
  const cl = lobby ? [['welcome', 'Welcome']] : cur ? [...STEPS.map(([k, n]) => [line(k, cur.pos), n]), ...(cur.pos < N ? [[line('reset', cur.pos), 'After this glass']] : [])] : lk.length && (!each) && !rv.length ? [['reveal', 'Before the reveal']] : [];
  const head = top(st.name, `<button class="cd" id="iv">Invite · ${esc(st.code)}</button>`) + (rv.length ? `<div class="gl"><button data-h="0" class="${hs === 0 ? 'on' : ''}">Run<small>the tasting</small></button>${rv.map((p) => `<button data-h="${p.pos}" class="rv${hs === p.pos ? ' on' : ''}">${L(p.pos)}<small>revealed</small></button>`).join('')}<button data-h="end" class="${hs === 'end' ? 'on' : ''}">★<small>results</small></button></div>` : '');
  const now = cl.find((c) => c[0] === clip), ICO = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
  const player = now ? `<div class="ply"><button id="pp" aria-label="${playing ? 'Pause' : 'Play'} ${FIRST}">${ICO(playing ? 'M7 5h3.6v14H7zM13.400 5H17v14h-3.600z' : 'M8 5l11.500 7L8 19z')}</button><div><b>${now[1]}</b><span class="trk"><i id="pg1"></i></span></div><span id="tm"></span><button id="rp" aria-label="Start this line again">${IC('<path d="M5 12a7 7 0 1 0 2.200-5.100"/><path d="M4.500 4v4.500H9"/>')}</button></div><div class="say2">${LINES[clip].map((x) => `<p>${esc(x)}</p>`).join('')}</div>` : `<p class="cn hnt">Tap a line when the table is ready for it. Turn your volume up.</p>`;
  const guideBox = cl.length ? `<div class="np2"><div class="hrow">${face(mem.talk ? 'Speaks from this phone' : 'Off tonight')}<button class="btn txt sm" id="no">${mem.talk ? 'Turn off' : 'Turn on'}</button></div>${mem.talk ? `<div class="chips">${cl.map(([k, n]) => `<button class="chip${clip === k ? ' on' : ''}" data-cl="${k}" aria-pressed="${clip === k}">${n}</button>`).join('')}</div>${player}` : ''}</div>` : '';
  const person = (g, p) => `<button class="pp ${p && g.done.includes(p) ? 'ok' : p && g.begun.includes(p) ? 'go' : ''}${g.away ? ' aw' : ''}" data-p="${g.id}"><i></i>${esc(g.name)}${g.hosting ? '<small>hosting</small>' : g.id === st.backup ? '<small>backup</small>' : g.away ? '<small>away</small>' : ''}</button>`;
  const at = cur?.pos, table = `<section><h2>${lobby ? (gs.length ? `${gs.length} at the table` : 'Nobody has joined yet') : cur ? !gs.length ? `Glass ${L(at)}: no guests yet` : `Glass ${L(at)}: ${guestsFor(at).ok.length} of ${guestsFor(at).ok.length + guestsFor(at).no.length} in` : 'At the table'}</h2><p class="cn" style="margin:2px 0 0">${gs.length ? 'Tap a name to make them backup host or let them back in.' : 'Guests scan the code or type it in. Their names show up here.'}${cur && gs.length ? ' Gold is done, orange has started.' : ''}</p><div class="ppl">${gs.map((g) => person(g, at)).join('')}</div>${!each && o.length > 1 ? o.slice(0, -1).map((p) => [p, guestsFor(p.pos).no]).filter((x) => x[1].length).map(([p, n]) => `<p class="cn" style="margin:10px 0 0">Glass ${L(p.pos)} still missing from ${esc(names(n.map((g) => g.name)))}.</p>`).join('') : ''}${gs.length && !st.backup && !done ? '<p class="cn" style="margin:10px 0 0">Choose a backup host, in case your battery gives out.</p>' : ''}</section>`;
  const pours = `<section><div class="hrow"><h2>Pouring list</h2><button class="btn txt sm" id="pk">${peek ? 'Hide the names' : 'Show the names'}</button></div><p class="cn" style="margin:2px 0 4px">${peek ? 'Keep this screen to yourself.' : 'Names are hidden, so you can put your phone on the table.'}</p>${st.pours.map((p) => `<div class="br2"${peek || p.rye ? '' : ' style="grid-template-columns:30px 1fr auto"'}><span class="ltr">${L(p.pos)}</span>${peek || p.rye ? `${pic(p.id)}<span>${esc(p.t)}</span>` : `<span>Glass ${L(p.pos)}</span>`}<small>${{ wait: 'not poured', open: 'tasting', locked: 'locked', revealed: 'revealed' }[p.state]}</small></div>`).join('')}</section>`;
  const inv = lobby ? `<section>${invite()}</section>` : '';
  const body = hs === 'end' ? boardHtml() : hs ? card(rv.find((p) => p.pos === hs)) : done ? `<div class="hush"><h1>That’s the tasting</h1><p>Everyone has the results on their own phone.</p></div>${boardHtml()}${pours}<section><button class="btn out w" data-lv>Close this tasting on my phone</button></section>` : lobby ? inv + guideBox + table + pours : guideBox + table + pours;
  // What happens next, one main button.
  let foot = '';
  if (lk.length) foot = `${rv.length && !each ? '' : '<button class="btn out" data-do="unlock">Let late answers in</button>'}<button class="btn" data-do="reveal" data-n="${lk[0].pos}">Reveal glass ${L(lk[0].pos)}</button>`;
  else if (o.length) foot = !each && wait.length ? `<button class="btn out" data-lk>Lock answers</button><button class="btn" data-do="open" data-n="${wait[0].pos}">Pour glass ${L(wait[0].pos)}</button>` : '<button class="btn" data-lk>Lock everyone’s answers</button>';
  else if (wait.length && (each || lobby)) foot = `${rv.length ? '<button class="btn out" data-do="finish">Finish here</button>' : ''}<button class="btn" data-do="open" data-n="${wait[0].pos}">Pour glass ${L(wait[0].pos)}</button>`;
  else if (!done) foot = '<button class="btn" data-do="finish">Finish the tasting</button>';
  draw(`host${hs}|${JSON.stringify([st.state, st.pours, gs, st.board, st.backup, peek, clip, playing, mem.talk])}`, head, body, foot, () => {
    on('#iv', () => ask(`<h2 id="shT">Invite guests</h2>${invite()}<button class="btn out" data-x>Close</button>`, bindInvite)); if (lobby) bindInvite();
    on('#pk', () => { peek = !peek; host(); }); on('#no', () => { mem.talk = !mem.talk; stop(); keep(); host(); });
    $$('[data-h]').forEach((b) => b.onclick = () => { hs = +b.dataset.h || (b.dataset.h === 'end' ? 'end' : 0); host(); });
    $$('[data-cl]').forEach((b) => b.onclick = () => { if (clip === b.dataset.cl && playing) au.pause(); else start(b.dataset.cl); });
    on('#pp', () => { if (playing) au.pause(); else start(clip); }); on('#rp', () => { au.currentTime = 0; start(clip); }); au.ontimeupdate();
    $$('[data-do]').forEach((b) => b.onclick = () => busy(b, async () => { const d = b.dataset.do, n = +b.dataset.n || null; stop(); if (await act(d, n) && d === 'reveal') { hs = n; host(); } else if (d !== 'reveal') { hs = 0; host(); } }));
    on('[data-lk]', lockAsk);
    $$('[data-p]').forEach((b) => b.onclick = () => { open = b.dataset.p; personSheet(); });
  });
  if (open) personSheet();
}
const invite = () => { const q = qrcode(0, 'M'); q.addData(link(st.code)); q.make(); return `<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: 'QR code to join this tasting' })}</div><p class="bigc">${esc(st.code)}</p><p class="cn" style="text-align:center;margin:6px 0 12px">Scan with the phone’s camera, or open ${esc(PAGE.replace(/^https?:\/\//, ''))} and type the code.</p><button class="btn out w" data-sh>Send the link</button>`; };
const bindInvite = () => $$('[data-sh]').forEach((b) => b.onclick = async () => { const url = link(st.code); try { if (APP) await native('share', `Join ${st.name} on RyeCentral. Code ${st.code}. ${url}`); else if (navigator.share) await navigator.share({ title: st.name, text: `Join ${st.name} on RyeCentral. Code ${st.code}.`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied.'); } } catch (e) { if (e.name !== 'AbortError') toast(url); } });
function lockAsk() {
  const miss = st.pours.filter((p) => p.state === 'open').map((p) => [p, guestsFor(p.pos).no]).filter((x) => x[1].length), left = st.reveal === 'end' ? st.pours.filter((p) => p.state === 'wait').length : 0;
  ask(`<h2 id="shT">Lock everyone’s answers?</h2>${miss.length ? `<p class="lead"><b>Not in yet:</b> ${miss.map(([p, n]) => `glass ${L(p.pos)} from ${esc(names(n.map((g) => g.name)))}`).join('; ')}. A phone that lost its wifi sends its answers when it’s back.</p>` : '<p class="lead">Every answer has arrived.</p>'}${left ? `<p class="lead">${left === 1 ? 'One glass hasn’t' : `${left} glasses haven’t`} been poured. Lock now and you go straight to the reveal.</p>` : ''}<button class="btn" id="y">${miss.length ? 'Lock anyway' : 'Lock answers'}</button><button class="btn out" data-x>${miss.length ? 'Wait for them' : 'Not yet'}</button>`, () => on('#y', (e) => busy(e.currentTarget, async () => { stop(); hs = 0; await act('lock'); sheet.close(); })));
}
let sheetKey = '';
function personSheet() {
  const g = st.guests.find((x) => x.id === open); if (!g) { sheet.close(); return; }
  const k = JSON.stringify([g.id, g.pin, g.hosting, st.backup]); if (sheet.open && k === sheetKey) return; sheetKey = k;
  ask(`<h2 id="shT">${esc(g.name)}</h2>${g.pin ? `<p class="lead">On the phone they want to use, ${esc(g.name)} scans the code, taps “I already joined”, and types this number. It works once, for 10 minutes.</p><p class="pin">${g.pin}</p>` : ''}
    ${g.hosting ? '<p class="lead">Helping you host from their phone.</p>' : `<button class="btn" data-a="backup">${st.backup === g.id ? 'Stop being backup host' : 'Make backup host'}</button>`}<button class="btn out" data-a="letin">${g.pin ? 'Get a new number' : 'Let them back in on another phone'}</button><button class="btn txt" data-a="remove">Remove from the tasting</button><button class="btn out" data-x>Close</button>`,
  () => $$('[data-a]', sheet).forEach((b) => b.onclick = () => { const a = b.dataset.a; if (a === 'remove' && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = `Tap again to remove ${g.name}`; return; } busy(b, async () => { const was = open; await act(a, null, a === 'backup' && st.backup === g.id ? null : g.id); if (a !== 'letin') sheet.close(); else open = was; }); }));
}
boot();
}
