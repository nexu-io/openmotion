const { execFileSync } = require('node:child_process');

// Apple Silicon requires a valid local signature even in disposable CI.
// This hook is only selected by the credential-free verification workflow.
module.exports = async ({ app }) => {
  if (process.env.OM_SKIP_NOTARIZE !== '1' || process.env.CSC_IDENTITY_AUTO_DISCOVERY !== 'false') {
    throw new Error('Verification signing requires explicit unsigned mode');
  }
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', app]);
  execFileSync('codesign', ['--verify', '--deep', '--strict', app]);
};
