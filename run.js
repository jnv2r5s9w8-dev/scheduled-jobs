/* The stand-in: opens the web app (the same program as the PC's) in a hidden browser, signed in with its own sign-in,
   with the few things the PC does through Windows supplied here: email through the same Gmail, texts through the same
   TextBee. The program runs its background jobs once, then this closes. The log says only how many jobs ran and how
   many emails and texts went: the program's own Settings show the details. */
'use strict';
const { chromium } = require('playwright');
const { SITE, need, say } = require('./common');

// Gmail and TextBee (the OA_ addresses are only for testing, as on the PC)
const MAIL = () => ({ host: process.env.OA_SMTP_HOST || 'smtp.gmail.com', port: +(process.env.OA_SMTP_PORT || 465), secure: !process.env.OA_SMTP_PORT });
const TEXTBEE_URL = () => String(process.env.OA_TEXTBEE_URL || 'https://api.textbee.dev/api/v1').replace(/\/+$/, '');
const count = { emails: 0, texts: 0, failed: 0 };
const SENT_ONCE = new Set();
const fail = (code, message) => { const e = new Error(message); e.code = code; return e; };

/* ---------- email: as the PC sends it (main.js mailSend) ---------- */
function gmail() {
  const user = String(process.env.OA_GMAIL_USER || '').trim(), pass = String(process.env.OA_GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  return user && pass ? { user, pass } : null;
}
function inlineImages(list) {
  return [].concat(list || []).slice(0, 3).filter(x => x && /^[\w.@-]{1,64}$/.test(String(x.cid || '')) && /^image\/(png|jpeg)$/.test(String(x.type || '')) && typeof x.base64 === 'string' && x.base64.length < 400000)
    .map(x => ({ filename: String(x.name || 'image.png').replace(/[^\w.-]/g, '').slice(0, 60) || 'image.png', content: Buffer.from(x.base64, 'base64'), contentType: x.type, cid: x.cid, contentDisposition: 'inline' }));
}
function mailError(e) {
  if (e && e.code && ['no_account', 'bad_login', 'unreachable', 'mail_error', 'duplicate'].includes(e.code)) return e;
  const t = String((e && (e.responseText || e.response || e.message)) || '');
  if (e && (e.code === 'EAUTH' || e.responseCode === 535 || /authenticat|invalid credentials|username and password/i.test(t))) return fail('bad_login', 'Gmail did not accept the address or app password');
  if (e && (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ESOCKET|ETIMEOUT/.test(String(e.code)) || /timed? ?out|getaddrinfo|connect/i.test(t))) return fail('unreachable', 'Could not reach Gmail');
  return fail('mail_error', t.slice(0, 200) || 'Email problem');
}
async function mailSend({ to, subject, text, fromName, html, images, onceKey, bcc, files }) {
  const acc = gmail(); if (!acc) throw fail('no_account', 'No Gmail account connected');
  const list = [].concat(to || []).map(x => String(x).trim()).filter(Boolean);
  const hidden = [].concat(bcc || []).map(x => String(x).trim()).filter(Boolean).slice(0, 400);
  if (!list.length && hidden.length) list.push(acc.user);
  if (!list.length) throw fail('mail_error', 'No email address');
  const k = onceKey ? String(onceKey).slice(0, 200) : '';
  if (k && SENT_ONCE.has(k)) throw fail('duplicate', 'Already sent');
  if (k) SENT_ONCE.add(k);
  try {
    const msg = { from: { name: String(fromName || '').trim() || acc.user, address: acc.user }, to: list.join(', '), subject: String(subject || ''), text: String(text || '') };
    if (hidden.length) msg.bcc = hidden.join(', ');
    if (html) { msg.html = String(html); const att = inlineImages(images); if (att.length) msg.attachments = att; }
    const extra = [].concat(files || []).filter(f => f && f.filename && f.bytes).slice(0, 5)
      .map(f => ({ filename: String(f.filename).replace(/[\\/:*?"<>|]/g, ' ').slice(0, 120), content: Buffer.from(f.bytes), contentType: String(f.contentType || 'application/octet-stream') }));
    if (extra.reduce((n, f) => n + f.content.length, 0) > 15 * 1024 * 1024) throw fail('mail_error', 'The attachment is too big to email');
    if (extra.length) msg.attachments = (msg.attachments || []).concat(extra);
    const nodemailer = require('nodemailer');
    const M = MAIL();
    const tr = nodemailer.createTransport({ host: M.host, port: M.port, secure: M.secure, auth: { user: acc.user, pass: acc.pass }, connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 60000 });
    const info = await tr.sendMail(msg);
    count.emails++;
    return { id: info.messageId || null };
  } catch (e) { if (k) SENT_ONCE.delete(k); count.failed++; throw mailError(e); }
}

/* ---------- texts: as the PC sends them (main.js textbee) ---------- */
function e164(n) {
  let p = String(n || '').replace(/[^\d+]/g, '');
  if (p.startsWith('00')) p = '+' + p.slice(2);
  if (p.startsWith('0')) p = '+44' + p.slice(1);
  else if (p.startsWith('44')) p = '+' + p;
  return p;
}
async function textbee(method, pathq, body) {
  const key = String(process.env.OA_TEXTBEE_KEY || '').trim();
  if (!key) throw fail('no_key', 'No texting key');
  let res;
  try { res = await fetch(TEXTBEE_URL() + pathq, { method, headers: { 'x-api-key': key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw fail('unreachable', 'Could not reach the texting service'); }
  const j = await res.json().catch(() => ({}));
  const msg = String((j && (j.message || j.error)) || '');
  if (res.status === 401) throw fail('bad_key', 'The texting key was not accepted');
  if (res.status === 429 || /limit/i.test(msg)) throw fail('limit', msg || 'Texting limit reached');
  if (!res.ok) throw fail('upstream_error', msg || ('HTTP ' + res.status));
  return j;
}
async function textSend(to, message, onceKey) {
  const k = onceKey ? String(onceKey).slice(0, 200) : '';
  if (k && SENT_ONCE.has(k)) throw fail('duplicate', 'Already sent');
  if (k) SENT_ONCE.add(k);
  try { const r = await textbee('POST', '/gateway/send-sms', { recipients: [e164(to)], message: String(message || '') }); count.texts++; return { ok: true, id: (r && r.data && (r.data._id || r.data.smsBatchId)) || null }; }
  catch (e) { if (k) SENT_ONCE.delete(k); count.failed++; throw e; }
}
async function textsReceived({ from, cursor } = {}) {
  const q = new URLSearchParams({ direction: 'received', order: 'asc', limit: '50' });
  if (cursor) q.set('cursor', cursor); else if (from) q.set('from', from);
  const r = await textbee('GET', '/gateway/messages?' + q.toString());
  const list = (r && r.data) || [];
  return { messages: list.map(m => ({ id: m._id, from: m.sender, body: m.message, at: m.receivedAt || m.createdAt })), nextCursor: (r.meta && r.meta.nextCursor) || null, hasMore: !!(r.meta && r.meta.hasMore) };
}

/* ---------- what the program can ask of "the PC" here ---------- */
const NODE = {
  mailStatus: async () => { const a = gmail(); return { configured: !!a, user: a ? a.user : '' }; },
  mailSend: async (to, subject, text, fromName, extra) => mailSend(Object.assign({}, extra || {}, { to, subject, text, fromName })),
  textsStatus: async () => ({ configured: !!String(process.env.OA_TEXTBEE_KEY || '').trim() }),
  textSend: async (to, message, onceKey) => textSend(to, message, onceKey),
  textsReceived: async (from, cursor) => textsReceived({ from, cursor })
};
// everything else the PC offers: harmless answers in the page (no files, folders, website publishing, updates, inboxes, news)
const PAGE_SIDE = `
(() => {
  window.OA_ROBOT = true; window.OA_NEWS_AUTO = false;
  const toB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const pack = v => v instanceof Uint8Array ? { __b64: toB64(v) } : v instanceof ArrayBuffer ? { __b64: toB64(new Uint8Array(v)) } : Array.isArray(v) ? v.map(pack) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)])) : v;
  const node = name => async (...args) => { const r = await window.__oaNode(name, pack(args)); if (r && r.__err) { const e = new Error(r.__err.message); e.code = r.__err.code; throw e; } return r; };
  const no = () => Promise.reject(Object.assign(new Error('Not on the online stand-in'), { code: 'standin' }));
  const ok = v => () => Promise.resolve(v);
  window.desktop = {
    dbConfig: async () => (window.OA_DB && window.OA_DB.url ? { url: window.OA_DB.url, key: window.OA_DB.key } : {}), setDbConfig: ok(true),
    windowNumber: ok(1), openWindow: ok(null), log: ok(true), notify: ok(true), copyText: ok(true),
    saveCopy: ok(true), loadCopy: ok(null), copiesInfo: ok({}), dataFiles: ok([]), openCopies: no, exportCopy: no, siteExport: no,
    openFile: no, saveFile: no, saveFiles: no, openSaved: no,
    cfStatus: ok({ connected: false }), cfConnect: no, cfSetDomain: no, cfPublish: no, cfPushInfo: ok(null),
    champFolder: no, champOpen: no, champWrite: no, champPosters: ok([]), champPosterRead: no, champOpenPosters: no,
    mailStatus: node('mailStatus'), mailSetAccount: no, mailSend: node('mailSend'), mailReceived: ok({ messages: [] }),
    beltmailStatus: ok({ configured: false }), beltmailSetAccount: no, beltmailReceived: ok({ messages: [] }),
    textsStatus: node('textsStatus'), textsSetKey: no, textSend: node('textSend'), textsReceived: node('textsReceived'),
    claudeStatus: ok({ configured: false }), claudeSetKey: no, askClaude: no, newsFeed: no, newsArticle: no, ebClubs: no,
    mapConfig: ok({ tileUrl: '', attribution: '' }), appSettings: ok({}), setAppSettings: ok(true),
    updateStatus: ok({}), updateLocal: ok(null), updateReadPiece: no, updateClaimPublish: no, updateReleasePublish: no, updateBegin: no, updatePiece: no, updateFinish: no, updateAbort: no, updateInstall: no, onUpdate: () => {}
  };
})();`;
const unpack = v => v && typeof v === 'object' ? (typeof v.__b64 === 'string' ? Buffer.from(v.__b64, 'base64') : Array.isArray(v) ? v.map(unpack) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]))) : v;

async function main(opts) {
  opts = opts || {};
  const email = need('OA_STANDIN_EMAIL'), password = need('OA_STANDIN_PASSWORD');
  const browser = await chromium.launch();
  let pageErrors = 0;
  try {
    const ctx = await browser.newContext({ timezoneId: 'Europe/London', locale: 'en-GB', serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
    await ctx.exposeFunction('__oaNode', async (name, args) => {
      if (!NODE[name]) return { __err: { code: 'standin', message: 'Not on the online stand-in' } };
      try { return await NODE[name](...unpack(args || [])); } catch (e) { return { __err: { code: (e && e.code) || 'error', message: String((e && e.message) || e).slice(0, 300) } }; }
    });
    await ctx.addInitScript(PAGE_SIDE);
    if (opts.prepare) await opts.prepare(ctx);   // (tests only)
    const page = await ctx.newPage();
    page.on('pageerror', () => { pageErrors++; });
    await page.goto(SITE() + '/app/?standin=1', { waitUntil: 'load', timeout: 60000 });
    // the program connects, finds no sign-in and shows its sign-in page: sign in as the stand-in
    await page.waitForFunction(() => window.oaRuntime && window.oaRuntime.client && typeof afterLogin === 'function' && document.getElementById('lg-email'), null, { timeout: 60000 });
    const signed = await page.evaluate(async ([e, p]) => { try { const s = await window.oaRuntime.signIn(e, p); await afterLogin(s); return ''; } catch (err) { return String((err && err.message) || err); } }, [email, password]);
    if (signed) throw new Error('The stand-in couldn\'t sign in: ' + signed);
    const out = await page.evaluate(() => window.oaRobotRun({}), null);
    if (out.skipped === 'pc') { say('The program came on on the PC, so it does the jobs itself.'); return 0; }
    if (out.skipped === 'setup') { say('The program on the PC doesn\'t have the 1.0.203 update yet, so the stand-in waits.'); return 0; }
    say('Ran ' + out.ran.length + ' job' + (out.ran.length === 1 ? '' : 's') + '.');
    const texts = count.texts + (out.queued || 0);
    say('Sent ' + count.emails + ' email' + (count.emails === 1 ? '' : 's') + ' and ' + texts + ' text' + (texts === 1 ? '' : 's') + '.' + (count.failed ? ' ' + count.failed + ' couldn\'t be sent.' : ''));
    if (out.errors.length) say(out.errors.length + ' job' + (out.errors.length === 1 ? '' : 's') + ' had a problem: the program\'s Settings say which.');
    if (pageErrors) say(pageErrors + ' error' + (pageErrors === 1 ? '' : 's') + ' in the page.');
    return out.errors.length || count.failed ? 1 : 0;
  } finally { await browser.close(); }
}
if (require.main === module) main().then(code => process.exit(code), e => { say('Stopped: ' + ((e && e.message) || e)); process.exit(1); });
module.exports = { main, PAGE_SIDE, NODE, count, unpack };
