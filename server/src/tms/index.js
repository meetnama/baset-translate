const config = require('../config');
const { LiveTmsClient } = require('./client');
const { MockTmsClient } = require('./mock');

// One live client for the whole server: it keeps the sign-in token and the language
// list between requests. The mock keeps per-run state, so it stays one per run.
let shared = null;
let sharedKey = '';

function createTmsClient() {
  if (config.mode === 'live') {
    if (!config.tms.token) {
      throw new Error('TRANSLATION_MODE=live but TMS_API_TOKEN is empty');
    }
    const key = JSON.stringify([
      config.tms.baseUrl, config.tms.token, config.tms.authMode, config.tms.oauthUrl,
      config.tms.projectTemplateUid, config.tms.asyncTimeoutMs,
    ]);
    if (!shared || key !== sharedKey) {
      shared = new LiveTmsClient(config.tms);
      sharedKey = key;
    }
    return shared;
  }
  return new MockTmsClient();
}

module.exports = { createTmsClient };
