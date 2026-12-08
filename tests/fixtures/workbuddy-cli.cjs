const fs = require('node:fs');
const args = process.argv.slice(2);
const value = (flag) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const configPath = value('--mcp-config');
const mcp = JSON.parse(fs.readFileSync(configPath, 'utf8'));
if (process.env.WORKBUDDY_TEST_CAPTURE) {
  fs.writeFileSync(process.env.WORKBUDDY_TEST_CAPTURE, JSON.stringify({
    args,
    configPath,
    mode: fs.statSync(configPath).mode & 0o777,
    mcp,
    productPath: process.env.ACC_PRODUCT_CONFIG_PATH,
    configDir: process.env.CODEBUDDY_CONFIG_DIR,
    inheritedAuth: process.env.CODEBUDDY_AUTH_TOKEN,
    inheritedProduct: process.env.ACC_PRODUCT_CONFIG_V3,
    pluginInstalls: process.env.CODEBUDDY_DISABLE_PLUGIN_INSTALLS,
    pluginBackgroundManagement: process.env.CODEBUDDY_PLUGIN_BACKGROUND_MANAGEMENT,
  }));
}
let prompt = args.includes('--') ? args[args.indexOf('--') + 1] : '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (text) => { prompt += text; });
process.stdin.on('end', () => {
  emit({ type: 'system', subtype: 'init', session_id: value('--resume') || 'workbuddy-session' });
  if (prompt === 'empty-exit') return;
  if (prompt === 'empty-success') {
    emit({ type: 'result', subtype: 'success', result: '' });
    return;
  }
  if (prompt === 'auth-error') {
    emit({ type: 'result', is_error: true, errors: ['Authentication required. Please use /login command'] });
    return;
  }
  if (prompt === 'wait') {
    emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Working' } } });
    setInterval(() => {}, 1000);
    return;
  }
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'mcp__openmotion__openmotion_edit_project', input: { projectId: 'test-project' } }] } });
  emit({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'Saved' }] } });
  if (prompt === 'tool-only') {
    emit({ type: 'result', subtype: 'success', result: '' });
    return;
  }
  emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: `Reply: ${prompt}` } } });
  emit({ type: 'result', subtype: 'success', result: `Reply: ${prompt}` });
});
