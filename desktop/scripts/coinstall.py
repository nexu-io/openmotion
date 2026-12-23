"""Disposable GitHub-hosted runners only. Never run against a user's profile."""
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import time

if os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted' or os.getenv('GITHUB_EVENT_NAME') != 'workflow_dispatch':
    raise SystemExit('Requires a disposable hosted runner')
os.chdir(Path(__file__).resolve().parents[1])
target = sys.argv[1]
windows = sys.platform == 'win32'
assert target == ('win:x64' if windows else 'mac:' + ('arm64' if platform.machine() == 'arm64' else 'x64'))
assets = {
    'win:x64': ('win-x64-setup.exe', '1be3dd03ca75355cb6b4e75c092ffc64eeb2c47e13cbc394a1e095912fdef416'),
    'mac:arm64': ('mac-arm64.dmg', '72702d837c50fdcbaed4def4767b5497806e0f5236c7d2b4aa6f86c21ca4f4d8'),
    'mac:x64': ('mac-x64.dmg', '4c30cba0f61d1d4f9f3d8c440bfe97a85640ac416f541d9b543e7f056595f01d'),
}
suffix, digest = assets[target]
legacy = Path('open-design-0.27.4-' + suffix).resolve()
candidate = next(Path('candidate').glob('*Setup*.exe' if windows else '*.dmg')).resolve()
evidence = Path('evidence')
evidence.mkdir()
version = json.loads(Path('package.json').read_text())['version']
base, patch = version.rsplit('.', 1)
upgrade = base + '.' + str(int(patch) + 1)
apps = Path(os.environ['LOCALAPPDATA']) / 'Programs' if windows else Path('/Applications')
data = Path(os.environ['APPDATA']) if windows else Path.home() / 'Library/Application Support'
namespace = 'release-stable' + {'win:x64': '-win', 'mac:x64': '-intel', 'mac:arm64': ''}[target]
project = data / 'Open Design/namespaces' / namespace / 'data/projects/coinstall/index.html'
old, new = 'Open Design', 'OpenDesign'


def run(*args, check=True):
    return subprocess.run(args, timeout=200, check=check, capture_output=True, text=True, errors='replace').stdout.strip()


def ps(command):
    return run('powershell.exe', '-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop';" + command)


def bundle(name):
    return apps / (name if windows else name + '.app')


def binary(name):
    return bundle(name) / (name + '.exe' if windows else 'Contents/MacOS/' + name)


def install(name, installer):
    if windows:
        subprocess.run([installer, '/currentuser', '/S'], check=True, timeout=240)
    elif installer.suffix == '.zip':
        run('ditto', '-x', '-k', installer, 'expanded')
        run('ditto', 'expanded/OpenDesign.app', bundle(name))
    else:
        mount = Path(os.environ['RUNNER_TEMP']) / 'image'
        run('hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, installer)
        try:
            run('ditto', mount / bundle(name).name, bundle(name))
        finally:
            run('hdiutil', 'detach', mount)
    assert binary(name).exists(), binary(name)


def pids(name):
    if windows:
        return ps("Get-CimInstance Win32_Process -Filter \"Name='" + name + ".exe'\" | Where-Object { $_.ExecutablePath -eq '" + str(binary(name)) + "' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object ProcessId").splitlines()
    return [line.split()[0] for line in run('ps', '-axo', 'pid=,command=').splitlines()
            if line.strip().split(maxsplit=1)[-1].startswith(str(binary(name))) and '--type=' not in line]


def stop(name):
    for pid in pids(name):
        if windows:
            run('taskkill', '/PID', pid, '/T', '/F', check=False)
        else:
            run('kill', '-TERM', pid, check=False)
    time.sleep(3)
    assert not pids(name), name


def record(step):
    assert hashlib.sha256(project.read_bytes()).hexdigest() == baseline
    print(step, baseline, flush=True)
    with (evidence / 'steps.txt').open('a') as output:
        print(step, baseline, file=output)


def capture(step):
    try:
        if windows:
            ps("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $r=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object Drawing.Bitmap($r.Width,$r.Height); [Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$r.Size); $b.Save((Join-Path $PWD 'evidence/" + step + ".png'),[Drawing.Imaging.ImageFormat]::Png)")
        else:
            run('screencapture', '-x', evidence / (step + '.png'))
    except subprocess.SubprocessError:
        print('Screenshot unavailable', step)


def launch(name, protocol=False):
    before = pids(name)
    uri = 'opendesign://invite' if name == old else 'openmotion://open'
    if windows:
        os.startfile(uri if protocol else str(binary(name)))
    else:
        run('open', uri if protocol else bundle(name))
    time.sleep(5 if before else 12)
    after = pids(name)
    assert len(after) == 1 and (not before or before == after), (name, before, after)
    record('launch ' + (uri if protocol else name))


def uninstall(name):
    if windows:
        exe = next(bundle(name).glob('*ninstall*.exe'))
        subprocess.run([exe, '/currentuser', '/S', '_?=' + str(bundle(name))], timeout=180, check=True)
    else:
        shutil.rmtree(bundle(name))
    assert not binary(name).exists()
    record('uninstall ' + name)


def check_version(expected):
    actual = (ps("(Get-Item -LiteralPath '" + str(binary(new)) + "').VersionInfo.ProductVersion")
              if windows else run('plutil', '-extract', 'CFBundleShortVersionString', 'raw', bundle(new) / 'Contents/Info.plist'))
    assert actual.split('+')[0] == expected, (actual, expected)
    record('installed ' + actual)


assert not bundle(old).exists() and not bundle(new).exists() and not project.exists()
subprocess.run(['curl.exe' if windows else 'curl', '-fLsS', '--retry', '3', '-o', legacy,
                'https://github.com/nexu-io/open-design/releases/download/open-design-v0.27.4/' + legacy.name], check=True)
with legacy.open('rb') as f:
    assert hashlib.file_digest(f, 'sha256').hexdigest() == digest
install(old, legacy)
project.parent.mkdir(parents=True, exist_ok=True)
project.write_text('<!doctype html><title>Legacy project</title><h1>Preserve this file</h1>')
baseline = hashlib.sha256(project.read_bytes()).hexdigest()
launch(old)
capture('before')
if windows:
    link = Path(os.environ['RUNNER_TEMP']) / 'alias'
    run('cmd', '/c', 'mklink', '/J', link, bundle(old))
    for path in [bundle(old), apps, bundle(old) / 'nested', link, link / 'child']:
        result = subprocess.run([candidate, '/S', '/currentuser', '/D=' + str(path)], timeout=90)
        assert result.returncode == 42, (path, result.returncode)
        record('blocked ' + path.name)
install(new, candidate)
check_version(version)
launch(new)
capture('after')
for name in (old, new):
    launch(name)
    launch(name, True)
for name in (new, old):
    stop(name)
launch(new, True)
assert not pids(old)
launch(old, True)
stop(new)
subprocess.run(['node', 'scripts/local-upgrade.mjs', version, upgrade], check=True)
payload = Path('download.exe' if windows else 'download.zip').resolve()
install(new, payload)
check_version(upgrade)
launch(new)
capture('upgraded')
stop(new)
uninstall(new)
stop(old)
launch(old, True)
stop(old)
install(new, candidate)
launch(new)
uninstall(old)
stop(new)
launch(new, True)
record('surviving new client')
