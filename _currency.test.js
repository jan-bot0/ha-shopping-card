// Proves the fix for #21: the currency token is preserved on parse and totals don't mix currencies.
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only' });
dom.window.eval(fs.readFileSync('shopping-card.js', 'utf8'));
const { parseItemText, formatTotals } = dom.window;
let ok = true;
const eq = (a, b, l) => { if (a !== b) { ok = false; console.error(`FAIL ${l}: got ${a}, want ${b}`); } };
eq(parseItemText('Milk 2 USD').currency, 'USD', 'suffix token');
eq(parseItemText('Milk $2').currency, '$', 'prefix token');
eq(parseItemText('Bread 1.50€').currency, '€', 'euro');
eq(parseItemText('Milk').currency, null, 'no price');
const items = [{ lineTotal: 2, currency: 'USD' }, { lineTotal: 1.5, currency: '€' }, { lineTotal: 1, currency: null }];
eq(formatTotals(items, '€'), '2.00USD + 2.50€', 'mixed totals');
if (!ok) process.exit(1);
console.log('ok');
