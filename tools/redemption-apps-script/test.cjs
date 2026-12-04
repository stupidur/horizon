const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(`${__dirname}/Code.gs`, 'utf8');
function harness(dedupe = false) {
  const rows = [];
  let held = false;
  const sheet = {
    getLastRow: () => rows.length,
    getRange(r, c, n, width) {
      return {
        getDisplayValues: () => rows.slice(r - 1, r - 1 + n).map(row => row.slice(c - 1, c - 1 + width).map(String)),
        setValues: values => values.forEach((row, i) => { rows[r - 1 + i] = Array.from(row); }),
      };
    },
  };
  const context = vm.createContext({
    SpreadsheetApp: { openById: () => ({ getSheetByName: () => sheet }), flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => { held = true; return true; }, releaseLock: () => { held = false; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
  });
  vm.runInContext(source.replace('DEDUPLICATE_CONTACT: false', `DEDUPLICATE_CONTACT: ${dedupe}`), context);
  rows.push(Array.from(vm.runInContext('HEADERS', context)));
  return { rows, context, locked: () => held, post: data => context.doPost({ postData: { length: 1000 }, parameter: data }) };
}
const valid = {
  request_id: '12345678-1234-4234-8234-123456789012', campaign: 'ouiorganic-free-sample',
  name: '測試申請人', phone: '0912345678', email: 'sample@example.com', postal_code: '001',
  city: '測試縣市', district: '測試區', address: '測試路 1 號', sample: 'free-sample',
  privacy_consent: 'yes', source_url: 'https://example.com/pages/sample',
};
const app = harness();
assert.equal(app.post(valid).ok, true);
assert.equal(app.rows.length, 2);
assert.equal(app.rows[1][4], '0912345678');
assert.equal(app.rows[1][6], '001');
assert.equal(app.rows[1][12], 'no');
assert.equal(app.rows[1][14], 'pending');
assert.equal(app.post(valid).ok, true);
assert.equal(app.rows.length, 2, 'retry must not create another row');
for (const bad of [{ email: 'wrong' }, { privacy_consent: '' }, { phone: '123' }, { website: 'bot' },
  { sample: 'other' }, { city: '' }, { campaign: 'other' }, { postal_code: '1234567' }, { name: 'x'.repeat(81) }]) {
  assert.equal(app.post({ ...valid, ...bad }).code, 'validation');
}
assert.equal(app.rows.length, 2);
assert.equal(app.locked(), false);
assert.equal(app.post({ ...valid, request_id: '22345678-1234-4234-8234-123456789012' }).ok, true, 'contact dedupe is opt-in');
const limited = harness(true);
limited.post(valid);
assert.equal(limited.post({ ...valid, request_id: '22345678-1234-4234-8234-123456789012', phone: '+886912345678' }).code, 'duplicate');
assert.equal(limited.rows.length, 2);
assert.equal(app.context.safeCell_('=IMPORTXML("url")'), '\'=IMPORTXML("url")');
assert.equal(app.context.safeCell_('+886912345678'), '\'+886912345678');
app.rows[0][0] = 'wrong header';
assert.equal(app.post({ ...valid, request_id: '32345678-1234-4234-8234-123456789012' }).code, 'server');
assert.equal(app.locked(), false, 'lock released on write failure');
assert.equal(app.context.doPost({ postData: { length: 13000 }, parameter: valid }).code, 'validation');
console.log('Passed: required fields, formats, consent, honeypot, retry idempotency, optional duplicate policy, text preservation, formula escaping, header guard, payload limit, lock release.');
