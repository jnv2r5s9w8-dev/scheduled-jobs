/* A quick look before starting a browser: if the program is open on the PC, it does the jobs, so this run stops here. */
'use strict';
const fs = require('fs');
const { need, dbConfig, signIn, readDocs, pcIsOn, say } = require('./common');
(async () => {
  // not set up yet: say which secret is missing, and wait (no failed run, so no email from GitHub)
  const missing = ['OA_SITE', 'OA_STANDIN_EMAIL', 'OA_STANDIN_PASSWORD'].filter(n => !String(process.env[n] || '').trim()).map(n => n === 'OA_SITE' ? 'SITE_URL' : n.replace(/^OA_/, ''));
  if (missing.length) {
    say('Not set up yet: add the secret' + (missing.length === 1 ? ' ' : 's ') + missing.join(', ') + '. Nothing to do.');
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'skip=true\n');
    return;
  }
  const db = await dbConfig(), token = await signIn(db, need('OA_STANDIN_EMAIL'), need('OA_STANDIN_PASSWORD'));
  const d = await readDocs(db, token, ['config/standin-pc']);
  const pc = d['config/standin-pc'];
  // the PC says it's online every 3 minutes (from 1.0.203): until it has, it wouldn't wait for the stand-in, so nothing runs
  const skip = !pc || pcIsOn(pc);
  say(!pc ? 'The program on the PC doesn\'t have the 1.0.203 update yet, so the stand-in waits. Nothing to do.'
    : skip ? 'The program is open on the PC, so it does the jobs itself. Nothing to do.' : 'The program isn\'t open on the PC. Running the jobs.');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'skip=' + (skip ? 'true' : 'false') + '\n');
})().catch(e => { say('Stopped: ' + e.message); process.exit(1); });
