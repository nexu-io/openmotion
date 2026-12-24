const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Backport the bounded UserProgramFiles copy from electron-builder's
// packages/app-builder-lib/templates/nsis/multiUser.nsh (MIT). The pinned
// 26.0.12 template reads NSIS_MAX_STRLEN characters from a variable-size
// shell allocation. A first install can fault inside the NSIS System plugin.
function prepareTemplate(source) {
  const start = source.indexOf('      System::Store S');
  const end = source.indexOf('      System::Store L', start);
  const original = source.slice(start, end);
  if (start < 0 || end < 0 || !original.includes('SHGetKnownFolderPath') || !original.includes('*$2(&w')) {
    throw new Error('Recheck the Windows known-folder workaround against the installed builder');
  }
  const lookup = original.split(/\r?\n/).find(line => line.includes('SHGetKnownFolderPath'));
  return source.slice(0, start) + [
    '      Push $1',
    '      Push $2',
    '      StrCpy $2 0',
    lookup,
    '      ${If} $1 == 0',
    "        System::Call 'KERNEL32::lstrcpynW(w .r0, p r2, i ${NSIS_MAX_STRLEN})p'",
    '      ${EndIf}',
    '      ${If} $2 != 0',
    "        System::Call 'OLE32::CoTaskMemFree(p r2)'",
    '      ${EndIf}',
    '      Pop $2',
    '      Pop $1',
  ].join('\n') + source.slice(end + '      System::Store L'.length);
}

if (require.main === module) {
  const nsis = require('app-builder-lib/out/targets/nsis/nsisUtil.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-nsis-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(nsis.nsisTemplatesDir, dir, { recursive: true });
  const template = path.join(dir, 'multiUser.nsh');
  fs.writeFileSync(template, prepareTemplate(fs.readFileSync(template, 'utf8')));
  // The upstream initializer creates /D before preInit can reject it.
  // installSection.nsh selects the approved directory before extraction.
  const installer = path.join(dir, 'installer.nsi');
  const source = fs.readFileSync(installer, 'utf8');
  const patched = source.replace('  SetOutPath $INSTDIR', '  SetOutPath $TEMP');
  if (source === patched) throw new Error('Recheck NSIS output directory initialization');
  fs.writeFileSync(installer, patched);
  nsis.nsisTemplatesDir = dir;
  require('electron-builder/cli.js');
}

module.exports = { prepareTemplate };
