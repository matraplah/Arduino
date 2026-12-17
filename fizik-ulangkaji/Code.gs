// Ulang Kaji Fizik Kertas 1 - kod pelayan Google Apps Script.
// Tampal kod ini dalam Extensions > Apps Script bagi Google Sheet data.
// Kunci rahsia dan PIN guru disimpan dalam tab "Tetapan", bukan di sini.

const BASE = 'https://raw.githubusercontent.com/matraplah/arduino/claude/charming-goodall-w8jiyz/fizik-ulangkaji/';

// Jalankan sekali selepas tampal kod: salin nama murid dan sediakan tab.
function setup() {
  const ss = SpreadsheetApp.getActive();
  const cfg = readCfg_();
  const src = SpreadsheetApp.openById(cfg.SENARAI_NAMA_ID).getSheets()[0].getDataRange().getValues();
  const rows = [['Nama', 'IC (4 digit akhir)']];
  src.slice(1).forEach(r => {
    const nama = String(r[0]).trim();
    if (!nama) return;
    const ic = String(r[1]).replace(/\D/g, '').padStart(12, '0');
    rows.push([nama, "'" + ic.slice(-4)]);
  });
  const m = ss.getSheetByName('Murid') || ss.insertSheet('Murid');
  m.clear();
  m.getRange(1, 1, rows.length, 2).setValues(rows);
  m.setFrozenRows(1);
  m.autoResizeColumns(1, 2);
  let j = ss.getSheetByName('Jawapan');
  if (!j) {
    j = ss.insertSheet('Jawapan');
    j.getRange(1, 1, 1, 5).setValues([['Masa', 'Nama', 'Soalan', 'Pilihan', 'Betul']]);
    j.setFrozenRows(1);
  }
  CacheService.getScriptCache().removeAll(['cfg', 'html']);
  Logger.log('Siap: ' + (rows.length - 1) + ' murid disalin.');
}

function doGet() {
  const cache = CacheService.getScriptCache();
  let html = cache.get('html');
  if (!html) {
    html = UrlFetchApp.fetch(BASE + 'app.html').getContentText();
    try { cache.put('html', html, 600); } catch (e) {}
  }
  return HtmlService.createHtmlOutput(html.replace(/%%BASE%%/g, BASE))
    .setTitle('Ulang Kaji Fizik K1')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function readCfg_() {
  const cache = CacheService.getScriptCache();
  const c = cache.get('cfg');
  if (c) return JSON.parse(c);
  const ss = SpreadsheetApp.getActive();
  const cfg = {};
  ss.getSheetByName('Tetapan').getDataRange().getValues().forEach(r => { if (r[0]) cfg[String(r[0]).trim()] = String(r[1]).trim(); });
  cfg.ANS = ss.getSheetByName('Kunci').getRange('B2:B401').getValues().map(r => String(r[0]).trim()).join('');
  cache.put('cfg', JSON.stringify(cfg), 600);
  return cfg;
}

function sign_(nama, cfg) {
  const raw = Utilities.computeHmacSha256Signature(nama, cfg.PIN_GURU + cfg.KUNCI_AES);
  return Utilities.base64EncodeWebSafe(raw).slice(0, 22);
}

function who_(token, cfg) {
  const i = String(token || '').lastIndexOf('|');
  const nama = String(token).slice(0, i);
  if (i < 1 || sign_(nama, cfg) !== String(token).slice(i + 1)) throw new Error('Sila log masuk semula.');
  return nama;
}

function murid_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Murid');
  return sh.getDataRange().getValues().slice(1).filter(r => r[0]).map(r => ({ nama: String(r[0]).trim(), ic: String(r[1]).replace(/\D/g, '') }));
}

// Jawapan pertama bagi setiap murid dan soalan: {nama: {q: [pilihan, betul, masa]}}
function rekod_() {
  const sh = SpreadsheetApp.getActive().getSheetByName('Jawapan');
  const v = sh.getDataRange().getValues().slice(1);
  const first = {};
  const recent = [];
  v.forEach(r => {
    const n = String(r[1]), q = Number(r[2]);
    if (!n || !q) return;
    first[n] = first[n] || {};
    if (!first[n][q]) first[n][q] = [String(r[3]), r[4] === 1 || r[4] === true || r[4] === '1', new Date(r[0]).getTime()];
  });
  v.slice(-60).reverse().forEach(r => { if (r[1]) recent.push([String(r[1]), Number(r[2]), r[4] === 1 || r[4] === true || r[4] === '1', new Date(r[0]).getTime()]); });
  return { first: first, recent: recent };
}

function api(action, p) {
  p = p || {};
  const cfg = readCfg_();
  if (action === 'names') return murid_().map(m => m.nama);
  if (action === 'login') {
    const m = murid_().find(x => x.nama === p.nama);
    if (!m || m.ic.slice(-4) !== String(p.ic || '').trim()) throw new Error('Nama atau nombor IC tidak sepadan.');
    return { token: m.nama + '|' + sign_(m.nama, cfg), nama: m.nama, key: cfg.KUNCI_AES };
  }
  if (action === 'me') {
    const nama = who_(p.token, cfg);
    return { nama: nama, key: cfg.KUNCI_AES, done: rekod_().first[nama] || {} };
  }
  if (action === 'answer') {
    const nama = who_(p.token, cfg);
    const q = Number(p.q), c = String(p.c);
    if (!(q >= 1 && q <= 400) || 'ABCD'.indexOf(c) < 0 || c.length !== 1) throw new Error('Jawapan tidak sah.');
    const betul = cfg.ANS.charAt(q - 1);
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      SpreadsheetApp.getActive().getSheetByName('Jawapan').appendRow([new Date(), nama, q, c, c === betul ? 1 : 0]);
    } finally { lock.releaseLock(); }
    return { jawapan: betul, betul: c === betul };
  }
  if (action === 'board') {
    who_(p.token, cfg);
    const r = rekod_();
    const list = murid_().map(m => {
      const d = r.first[m.nama] || {};
      const qs = Object.keys(d);
      return { n: m.nama, a: qs.length, b: qs.filter(q => d[q][1]).length, t: qs.reduce((x, q) => Math.max(x, d[q][2]), 0) };
    });
    return { list: list, recent: r.recent.slice(0, 12) };
  }
  if (action === 'guru') {
    if (String(p.pin) !== cfg.PIN_GURU) throw new Error('PIN guru salah.');
    const r = rekod_();
    return { murid: murid_().map(m => ({ n: m.nama, d: r.first[m.nama] || {} })), ans: cfg.ANS, key: cfg.KUNCI_AES, recent: r.recent.slice(0, 20) };
  }
  throw new Error('Tindakan tidak dikenali.');
}
