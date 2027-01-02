'use strict';
/*
 * How long the CSV import takes as statements grow, for one or two versions of the app.
 * Decision 5 in docs/decisions.md quotes this output.
 *   node eval/import-speed.js index.html                    # this version
 *   node eval/import-speed.js index.html /path/to/old.html  # compare with another version
 *
 * The test statement A (testdata/A_northshore_chequing.csv) is repeated with its years shifted, so
 * each copy is a new year of the same household and no rows are removed as duplicates. Two cases
 * bracket real statements:
 *   repeating  - every year has the same descriptions (the best case for remembering answers)
 *   43% new    - 43% of rows get a serial number added, so their description is new; this is the
 *                share in the test statements A, B and D (155 distinct descriptions in 358 rows)
 *   all new    - every description gets a serial number, so none repeats (the worst case) Each size runs 7 times and the median is reported. Rows
 * double each step, so a linear pipeline roughly doubles its time and a quadratic one quadruples.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readApp, between, MARKERS } = require('../tests/app-source');

function loader(appFile) {
  const source = readApp(appFile);
  const slice = ([a, b]) => between(source, a, b, appFile);
  return () => {
    const code = [
      'var data={months:[{expenses:[]}]};',
      "var document={getElementById:function(){return {innerHTML:''};}};",
      'function esc(s){return String(s);}',
      'function impRender(){}',
      'var imp={rows:[],hdr:[],tx:[],mer:{},auto:{},cat:{},map:null,s:null,dmy:false};',
      slice(MARKERS.rules),
      slice(MARKERS.pipeline)
    ].join('\n');
    const ctx = vm.createContext({});
    vm.runInContext(code, ctx);
    return ctx;
  };
}

const lines = fs.readFileSync(path.join(__dirname, '..', 'testdata', 'A_northshore_chequing.csv'), 'utf8').split('\n');
const at = lines.findIndex((l) => /date/i.test(l));
const head = lines.slice(0, at + 1),
  body = lines.slice(at + 1).filter(Boolean);
function statement(copies, share) {
  const rows = [];
  let serial = 0;
  for (let k = 0; k < copies; k++)
    body.forEach((l) => {
      let row = l.replace(/\d{4}/, (y) => String(+y + k));
      // `share` of rows (spread evenly) get a serial number, so their description is new.
      if (Math.floor((serial + 1) * share) > Math.floor(serial * share))
        row = row.replace(/^([^,]*,"?)/, (m) => m + 'REF' + serial + ' ');
      serial++;
      rows.push(row);
    });
  return { text: head.concat(rows).join('\n'), rows: rows.length };
}

function time(load, text) {
  const runs = [];
  for (let i = 0; i < 7; i++) {
    const ctx = load();
    ctx.imp.quiet = true;
    const t0 = process.hrtime.bigint();
    ctx.impLoad(text);
    runs.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return runs.sort((a, b) => a - b)[3];
}

const apps = process.argv.slice(2).length ? process.argv.slice(2) : [path.join(__dirname, '..', 'index.html')];
const loads = apps.map(loader);
[
  ['repeating', 0],
  ['43% new', 0.43],
  ['all new', 1]
].forEach(([kind, share]) => {
  console.log(`\ndescriptions: ${kind}`);
  console.log('rows     ' + apps.map((a, i) => `app ${i + 1} (ms)`.padStart(14)).join(''));
  [4, 8, 16, 32, 64].forEach((copies) => {
    const s = statement(copies, share);
    loads.forEach((l) => time(l, s.text)); // warm up the JIT at this size
    console.log(String(s.rows).padEnd(9) + loads.map((l) => time(l, s.text).toFixed(0).padStart(14)).join(''));
  });
});
apps.forEach((a, i) => console.log(`app ${i + 1}: ${a}`));
