var crypto = require('crypto');

// Clients without a key retain the original API. A new purchase needs a new key.
module.exports = function (req, res, records, customers) {
  var key = req.headers['idempotency-key'];
  if (key === undefined) return { save: function () {} };
  if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(key)) {
    res.status(400).json({ error: 'Invalid idempotency key' });
    return null;
  }
  var digest = crypto.createHash('sha256')
    .update(JSON.stringify([req.params.id, req.body])).digest('hex');
  var saved = records.find(function (row) { return row.requestKey === key; });
  if (saved) {
    if (saved.requestDigest !== digest) {
      res.status(409).json({ error: 'Request key already used for different details' });
    } else if (customers) {
      var customer = customers.find(function (c) { return c.id === saved.customerId; });
      res.status(201).json({ ok: true, customer: customer, settlement: saved });
    } else {
      res.status(201).json(saved);
    }
    return null;
  }
  return { save: function (row) {
    row.requestKey = key;
    row.requestDigest = digest;
  } };
};
