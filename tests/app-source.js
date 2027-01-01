'use strict';
// Helpers shared by the tests and eval/eval.js.
const fs = require('node:fs');
const path = require('node:path');

// The whole app as one string: index.html with each <script src="..."> file put in its place,
// so the code can be searched by markers whether it lives in one file or several.
function readApp(file) {
  const html = fs.readFileSync(file, 'utf8');
  return html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (tag, src) => '<script>\n' + fs.readFileSync(path.join(path.dirname(file), src), 'utf8') + '</script>'
  );
}

// The source between two markers. Each marker can be a list of alternatives, newest first,
// so older one-file versions of the app (which had no comment markers) still load.
function between(source, from, to, label = 'the app') {
  const pick = (list, start) => {
    for (const m of [].concat(list)) {
      const i = source.indexOf(m, start);
      if (i >= 0) return i;
    }
    return -1;
  };
  const a = pick(from, 0);
  const b = a < 0 ? -1 : pick(to, a + 1);
  if (a < 0 || b < 0) throw new Error(`Could not find "${[].concat(from)[0]}" ... "${[].concat(to)[0]}" in ${label}.`);
  return source.slice(a, b);
}

// Marker pairs for the code the tests run. The second entry in each list matches older versions.
const MARKERS = {
  rules: [
    ['/* csv-rules:start', 'var CATS=['],
    ['/* csv-rules:end', 'function prevMonth']
  ],
  pipeline: [
    ['/* csv-pipeline:start', 'function parseCSV'],
    ['/* csv-pipeline:end', 'function impRender']
  ],
  finance: [['/* finance-logic:start'], ['/* finance-logic:end']],
  trends: [['/* trend-logic:start'], ['/* trend-logic:end']],
  advisor: [['/* advisor-logic:start'], ['/* advisor-logic:end']],
  sqlExport: [['/* sql-export:start'], ['/* sql-export:end']],
  storage: [['/* storage-logic:start'], ['/* storage-logic:end']]
};

module.exports = { readApp, between, MARKERS };
