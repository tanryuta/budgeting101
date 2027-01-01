/**
 * The web app's CSV cleaning and categorising code, run unchanged on the server.
 * It is read from ../js/app.js between its markers, so there is one copy of the rules to maintain.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');

function between(start: string, end: string) {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`js/app.js no longer has the ${start} markers`);
  return app.slice(a, b);
}

const PUSH = "imp.tx.push({ ym: d.y + '-' + ('0' + d.m).slice(-2), nm: nm, sp: sp, raw: raw });";
let pipeline = between('/* csv-pipeline:start', '/* csv-pipeline:end');
if (!pipeline.includes(PUSH)) throw new Error('The CSV pipeline changed: update PUSH in server/src/logic.ts');
// The web app only needs the month; the database also needs the day.
pipeline = pipeline.replace(PUSH, PUSH.replace('raw: raw', "raw: raw, day: ('0' + d.d).slice(-2)"));

// Keep the date and amount of each card-side "payment received" row, so it can be matched to the payment.
const XFER_PUSH = 'imp.xfer.push(raw);';
if (!pipeline.includes(XFER_PUSH)) throw new Error('The CSV pipeline changed: update XFER_PUSH in server/src/logic.ts');
pipeline = pipeline.replace(
  XFER_PUSH,
  XFER_PUSH + " imp.got.push({ date: d.y + '-' + ('0' + d.m).slice(-2) + '-' + ('0' + d.d).slice(-2), sp: sp, raw: raw });",
);

const script = new vm.Script(
  [
    'var data={months:[{expenses:[]}],cats:USER_CATS};',
    "var document={getElementById:function(){return {innerHTML:'',textContent:''};}};",
    'function esc(s){return String(s);} function impRender(){}',
    "var imp={rows:[],hdr:[],tx:[],mer:{},auto:{},cat:{},got:[],map:null,s:null,dmy:false,quiet:true,noLearn:true};",
    between('/* csv-rules:start', '/* csv-rules:end'),
    pipeline,
    'impLoad(INPUT);',
  ].join('\n'),
);

export type ImportRow = {
  date: string;
  kind: 'income' | 'expense';
  cents: number;
  description: string;
  merchant: string;
  category: string;
  key: string;
};

function run(csv: string, categories?: string[]) {
  const ctx = vm.createContext({ INPUT: csv, USER_CATS: categories }) as any;
  script.runInContext(ctx, { timeout: 5_000 });
  return ctx;
}

export const DEFAULT_CATEGORIES: string[] = [...run('').CATS];

export function readStatement(csv: string, categories?: string[]) {
  const ctx = run(csv, categories && [...categories]);
  const rows: ImportRow[] = ctx.imp.tx.map((t: any) => {
    const income = ctx.isInc(ctx.imp.mer[t.nm]);
    // The pipeline treats money spent as positive; income is stored positive too.
    const cents = Math.round((income ? -t.sp : t.sp) * 100);
    const date = `${t.ym}-${t.day}`;
    return {
      date,
      kind: income ? 'income' : 'expense',
      cents,
      description: String(t.raw).slice(0, 200),
      merchant: t.nm,
      category: income ? 'Income' : ctx.imp.auto[t.nm] || 'Other',
      key: `${date}|${String(t.raw).toLowerCase()}|${Math.round(t.sp * 100)}`,
    };
  });
  return {
    rows: rows.filter((r) => r.cents !== 0),
    skipped: ctx.imp.s?.bad ?? 0,
    duplicates: ctx.imp.s?.dup ?? 0,
    transfers: ctx.imp.xfer?.length ?? 0,
    receipts: [...(ctx.imp.got ?? [])].map((g: any) => {
      const cents = Math.round(Math.abs(g.sp) * 100);
      return { date: String(g.date), cents, key: `${g.date}|${String(g.raw).toLowerCase()}|${cents}` };
    }),
  };
}

export type Statement = ReturnType<typeof readStatement>;
