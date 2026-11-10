// Writes test/windows/: trial files for "Lock it on" that can be tried on a Windows PC before 10x Blocker is in a store.
// They hold only the three window settings from the real lock file (private windows, guest windows, new profiles off),
// not the part that installs 10x Blocker, which only works for a store copy. Same format, made by the same code.
//   node tools/lock-trial-files.js
'use strict';
const fs = require('fs'), path = require('path');
const LF = require('../extension/src/core/lockfile.js');
const out = path.join(__dirname, '..', 'test', 'windows');
fs.mkdirSync(out, { recursive: true });
const NOTE = { lock: '; TRIAL ONLY: the window settings of 10x Blocker\'s lock, without installing it. Undo with the matching undo file.',
  undo: '; TRIAL ONLY: undoes the trial file (the same window settings, nothing else).' };
for (const browser of ['chrome', 'edge']) {
  // the real file minus its install line and its own notes, with the trial note instead
  const keep = (text, kind) => { const l = text.split('\r\n').filter((x) => !/^"ExtensionSettings"=/.test(x) && !/^;/.test(x)); l.splice(2, 0, NOTE[kind]); return l.join('\r\n'); };
  const lock = keep(LF.lockReg({ browser, id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }), 'lock');
  const undo = keep(LF.undoReg({ browser }), 'undo');
  fs.writeFileSync(path.join(out, 'trial-lock-' + browser + '.reg'), Buffer.from(LF.encode(lock)));
  fs.writeFileSync(path.join(out, 'trial-undo-' + browser + '.reg'), Buffer.from(LF.encode(undo)));
}
console.log('wrote ' + fs.readdirSync(out).join(', '));
