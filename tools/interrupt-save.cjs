// Test-only interruption between writing the private file and replacing settings.
const fs = require('node:fs/promises');
const rename = fs.rename;
let fail = true;
fs.rename = async function (from, to) {
  if (fail && to === process.env.OCTET_CONFIG) {
    fail = false;
    throw new Error('fixture-key simulated file failure');
  }
  return rename(from, to);
};
require('node:module').syncBuiltinESMExports();
