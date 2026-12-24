// Exercise the pinned updater's selection and download on loopback. Unsigned
// runners apply the verified payload externally, without bypassing Squirrel.
import { AppUpdater } from 'electron-updater/out/AppUpdater.js';
import { NodeHttpExecutor } from 'builder-util/out/nodeHttpExecutor.js';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { basename, join } from 'node:path';
import assert from 'node:assert/strict';

const [current, next] = process.argv.slice(2);
let directory = 'candidate';
const server = createServer((req, res) => {
  const file = join(directory, basename(new URL(req.url, 'http://localhost').pathname));
  if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.setHeader('Content-Length', statSync(file).size);
  createReadStream(file).pipe(res);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const url = 'http://127.0.0.1:' + server.address().port;
  async function check(version, expected) {
    const updater = new AppUpdater(null, {
      version, isPackaged: true, userDataPath: 'evidence', whenReady: async () => {},
    });
    updater.httpExecutor = new NodeHttpExecutor();
    updater.autoDownload = false;
    updater.channel = 'pilot';
    updater.allowDowngrade = false;
    updater.setFeedURL({ provider: 'generic', url, channel: 'pilot' });
    const result = await updater.checkForUpdates();
    assert.equal(result.isUpdateAvailable, expected);
    return { result, updater };
  }
  await check(current, false);
  directory = 'upgrade';
  const { result } = await check(current, true);
  assert.equal(result.updateInfo.version, next);
  const ext = process.platform === 'darwin' ? '.zip' : '.exe';
  const file = result.updateInfo.files.find(item => item.url.endsWith(ext) && !item.url.includes('Portable'));
  assert.ok(file && file.sha512 && basename(file.url) === file.url && /^OpenDesign-[\w.-]+$/.test(file.url));
  const response = await fetch(new URL(file.url, url), { redirect: 'error' });
  assert.equal(response.status, 200);
  const hash = createHash('sha512');
  await pipeline(response.body, async function* (chunks) {
    for await (const chunk of chunks) {
      hash.update(chunk);
      yield chunk;
    }
  }, createWriteStream('download' + ext));
  assert.equal(hash.digest('base64'), file.sha512);
  assert.equal(statSync('download' + ext).size, file.size);
  await check(next, false);
  directory = 'candidate';
  await check(next, false);
} finally {
  server.close();
  server.closeAllConnections();
}
