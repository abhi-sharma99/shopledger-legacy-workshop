var fs = require('fs');
var path = require('path');

var DB_FILE = path.join(__dirname, '..', 'data', 'db.json');

function ensureStructure(db) {
  if (!db.products) db.products = [];
  if (!db.orders) db.orders = [];
  if (!db.customers) db.customers = [];
  if (!db.settlements) db.settlements = [];
  if (!db.auditLog) db.auditLog = [];
  if (!db.nextOrderId) db.nextOrderId = 1001;
  if (!db.nextSettlementId) db.nextSettlementId = 501;
  return db;
}

// Keep the original snapshot out of serialized records.
var snapshots = new WeakMap();

exports.read = function () {
  var raw = fs.readFileSync(DB_FILE, 'utf8');
  var parsed = JSON.parse(raw);
  snapshots.set(parsed, raw);
  return ensureStructure(parsed);
};

exports.write = function (db) {
  ensureStructure(db);
  var next = JSON.stringify(db, null, 2);
  // Exclusive creation serializes writers across processes on the same filesystem.
  var pending = DB_FILE + '.pending';
  var fd;
  try {
    fd = fs.openSync(pending, 'wx', 0o600);
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    throw conflict('Another save is pending. Check for interrupted saves before retrying.');
  }
  try {
    if (snapshots.get(db) !== fs.readFileSync(DB_FILE, 'utf8')) {
      throw conflict('Records changed. Refresh and retry.');
    }
    fs.writeFileSync(fd, next);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(pending, DB_FILE);
    snapshots.set(db, next);
  } catch (err) {
    if (fd !== undefined) fs.closeSync(fd);
    fs.unlinkSync(pending);
    throw err;
  }
};

function conflict(message) {
  var error = new Error(message);
  error.status = 409;
  return error;
}

exports.appendAudit = function (db, action, details) {
  if (!db.auditLog) db.auditLog = [];
  db.auditLog.unshift({
    ts: new Date().toISOString(),
    action: action,
    details: details || ''
  });
  if (db.auditLog.length > 100) {
    db.auditLog = db.auditLog.slice(0, 100);
  }
};
