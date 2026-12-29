/* Shared by check.js and run.js: where the web app is (a secret), and its database (read from the site, as its phone version does). */
'use strict';
const need = name => { const v = String(process.env[name] || '').trim(); if (!v) throw new Error('Missing the secret ' + name.replace(/^OA_/, '')); return v; };
const SITE = () => need('OA_SITE').replace(/\/+$/, '');
async function dbConfig() {
  const r = await fetch(SITE() + '/app/config.js', { signal: AbortSignal.timeout(20000), headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error('The site didn\'t answer (' + r.status + ')');
  const m = /window\.OA_DB\s*=\s*(\{[^;]*\})\s*;/.exec(await r.text());
  const c = m ? JSON.parse(m[1]) : null;
  if (!c || !c.url || !c.key) throw new Error('The site has no database address yet');
  return { url: String(c.url).replace(/\/+$/, ''), key: c.key };
}
async function signIn(db, email, password) {
  const r = await fetch(db.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: db.key, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('The stand-in\'s sign-in wasn\'t accepted (' + r.status + ')');
  return j.access_token;
}
async function readDocs(db, token, paths) {
  const q = 'select=path,data&path=in.(' + paths.map(p => '"' + p + '"').join(',') + ')';
  const r = await fetch(db.url + '/rest/v1/docs?' + q, { headers: { apikey: db.key, authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('The database didn\'t answer (' + r.status + ')');
  const out = {}; for (const row of await r.json()) out[row.path] = row.data; return out;
}
// the PC said it was online in the last 8 minutes: it does the jobs itself
const FRESH_MS = 8 * 60 * 1000;
const pcIsOn = d => !!(d && Date.parse(d.at || 0) > Date.now() - FRESH_MS);
// anything printed goes in the run log, which anyone can read on a public project: no email addresses or phone numbers
const clean = t => String(t == null ? '' : t).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[address]').replace(/\+?\d[\d ]{8,}\d/g, m => m.replace(/\D/g, '').length >= 10 ? '[number]' : m);
const say = (...a) => console.log(clean(a.join(' ')));
module.exports = { SITE, need, dbConfig, signIn, readDocs, pcIsOn, clean, say };
