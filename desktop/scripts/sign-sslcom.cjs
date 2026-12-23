const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Jsign accepts environment references for both passwords. Never interpolate
// values into a command line or surface provider diagnostics containing them.
module.exports = async ({ path }) => {
  const jar = join(process.env.RUNNER_TEMP, 'jsign-7.2.jar');
  const digest = createHash('sha256').update(readFileSync(jar)).digest('hex');
  if (digest !== '9a99673bb011cc1d7faf00bc840a6b333fc8a9b596098da2f92946b68297f067') {
    throw new Error('Jsign checksum mismatch');
  }
  const result = spawnSync('java', [
    '-jar', jar, '--storetype', 'ESIGNER', '--storepass', 'env:ESIGNER_STOREPASS',
    '--keypass', 'env:ESIGNER_TOTP', '--alias', process.env.ESIGNER_CREDENTIAL_ID,
    '--alg', 'SHA-256', '--tsaurl', 'http://ts.ssl.com', '--tsmode', 'RFC3161', path,
  ], { stdio: 'ignore', timeout: 180000 });
  if (result.status !== 0) throw new Error('SSL.com signing failed');
};
