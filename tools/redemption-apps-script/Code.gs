/** Public write-only endpoint. Never return applicant details from this project. */
const CONFIG = Object.freeze({
  SPREADSHEET_ID: '1MOVRdTtjEbaQvkX696RRHW8cxw9izXjDTWjTKe4Phgw',
  SHEET_NAME: 'Submissions',
  CAMPAIGN: 'ouiorganic-free-sample',
  SAMPLES: ['free-sample'],
  ACCEPTING_SUBMISSIONS: true,
  // Set true only after the merchant confirms one claim per email OR phone.
  DEDUPLICATE_CONTACT: false,
});

const HEADERS = ['submitted_at', 'request_id', 'campaign', 'name', 'phone', 'email',
  'postal_code', 'city', 'district', 'address', 'sample', 'privacy_consent',
  'marketing_consent', 'source_url', 'status', 'tracking_number', 'notes'];

/** Run once from the editor. Does not overwrite existing applicant rows. */
function setupSheet() {
  const sheet = getSheet_();
  if (!sheet.getLastRow()) sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  assertHeaders_(sheet);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#e8f0e9');
  // Text formatting preserves leading zeroes and international phone prefixes.
  sheet.getRange('B:Q').setNumberFormat('@');
  sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');
  if (!sheet.getFilter()) sheet.getRange(1, 1, sheet.getMaxRows(), HEADERS.length).createFilter();
}

function doGet() {
  return json_({ ok: true, service: 'redemption', version: 1 });
}

function doPost(e) {
  let requestId = '';
  try {
    if (!e || !e.postData || e.postData.length > 12000) return reply_(false, 'validation', requestId);
    const data = e.parameter || {};
    requestId = String(data.request_id || '');
    if (!/^[a-f0-9-]{36}$/i.test(requestId)) return reply_(false, 'validation', '');
    if (!CONFIG.ACCEPTING_SUBMISSIONS) return reply_(false, 'closed', requestId);
    const fields = validate_(data);
    if (!fields) return reply_(false, 'validation', requestId);
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return reply_(false, 'busy', requestId);
    try {
      const sheet = getSheet_();
      assertHeaders_(sheet);
      const last = sheet.getLastRow();
      if (last > 1) {
        // Durable idempotency: an uncertain network response can be retried safely.
        const records = sheet.getRange(2, 2, last - 1, 5).getDisplayValues();
        const existing = records.find(row => row[0] === requestId);
        if (existing) {
          // Only acknowledge the same campaign + contact identity.
          const same = existing[1] === CONFIG.CAMPAIGN && phoneKey_(existing[3]) === phoneKey_(fields.phone)
            && existing[4].toLowerCase() === fields.email;
          return reply_(same, same ? 'saved' : 'validation', requestId);
        }
        if (CONFIG.DEDUPLICATE_CONTACT && records.some(row => row[1] === CONFIG.CAMPAIGN &&
          (phoneKey_(row[3]) === phoneKey_(fields.phone) || row[4].toLowerCase() === fields.email))) {
          return reply_(false, 'duplicate', requestId);
        }
      }
      const row = [new Date(), requestId, CONFIG.CAMPAIGN, fields.name, fields.phone, fields.email,
        fields.postal_code, fields.city, fields.district, fields.address, fields.sample,
        'yes', fields.marketing_consent, fields.source_url, 'pending', '', ''];
      const range = sheet.getRange(last + 1, 1, 1, HEADERS.length);
      range.setValues([row.map(safeCell_)]);
      SpreadsheetApp.flush();
      return reply_(true, 'saved', requestId);
    } finally {
      lock.releaseLock();
    }
  } catch (_) {
    // Do not log payloads or send exception / spreadsheet details to visitors.
    return reply_(false, 'server', requestId);
  }
}

function validate_(data) {
  if (data.website || data.campaign !== CONFIG.CAMPAIGN || data.privacy_consent !== 'yes') return null;
  const limits = { name: 80, phone: 25, email: 254, postal_code: 6, city: 80, district: 80, address: 300, sample: 80, source_url: 500 };
  const fields = {};
  for (const key of Object.keys(limits)) {
    const value = String(data[key] || '').trim();
    if (!value || value.length > limits[key] || /[\u0000-\u001f\u007f]/.test(value)) return null;
    fields[key] = value;
  }
  fields.email = fields.email.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) return null;
  if (!/^\+?[0-9 ()-]{8,25}$/.test(fields.phone) || !/^\d{8,15}$/.test(phoneKey_(fields.phone))) return null;
  if (!/^\d{3,6}$/.test(fields.postal_code) || !CONFIG.SAMPLES.includes(fields.sample)) return null;
  if (!/^https?:\/\/[^\s/?#]+(?:\/[^\s?#]*)?$/.test(fields.source_url)) return null;
  if (data.marketing_consent && data.marketing_consent !== 'yes') return null;
  fields.marketing_consent = data.marketing_consent === 'yes' ? 'yes' : 'no';
  return fields;
}

function phoneKey_(phone) {
  // Taiwan local and +886 forms compare equally; other countries retain digits.
  return String(phone).replace(/\D/g, '').replace(/^8860?([9]\d{8})$/, '0$1');
}

function safeCell_(value) {
  // Prevent spreadsheet/CSV formula injection, including =, +, -, @ prefixes.
  return typeof value === 'string' && /^\s*[=+@-]/.test(value) ? "'" + value : value;
}

function getSheet_() {
  const sheet = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID).getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) throw new Error('Missing submissions sheet');
  return sheet;
}

function assertHeaders_(sheet) {
  const actual = sheet.getRange(1, 1, 1, HEADERS.length).getDisplayValues()[0];
  if (actual.join('\t') !== HEADERS.join('\t')) throw new Error('Header mismatch');
}

function reply_(ok, code, requestId) {
  return json_({ ok: ok, code: code, request_id: requestId });
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
