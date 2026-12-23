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
        assert Path('expanded/OpenDesign.app/Contents/MacOS/OpenDesign').is_file()
        run('codesign', '--verify', '--deep', '--strict', 'expanded/OpenDesign.app')
        shutil.rmtree(bundle(name))
        shutil.move('expanded/OpenDesign.app', bundle(name))
    else:
        mount = Path(os.environ['RUNNER_TEMP']) / 'image'
        run('hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, installer)
        try:
            run('ditto', mount / bundle(name).name, bundle(name))
        finally:
            run('hdiutil', 'detach', mount)
    assert binary(name).exists(), binary(name)


def pids(name):
    # The legacy app also runs Node sidecars using its Electron executable.
    # Count independent process trees, excluding descendants of the same app.
    if windows:
        output = ps(f"""
          $all = @(Get-CimInstance Win32_Process -Filter "Name='{name}.exe'" |
            Where-Object {{ $_.ExecutablePath -eq '{binary(name)}' }})
          $all | Where-Object {{ $_.ParentProcessId -notin $all.ProcessId -and $_.CommandLine -notmatch '--type=' }} |
            ForEach-Object ProcessId
        """)
        return output.splitlines()
    rows = [line.split(maxsplit=2) for line in run('ps', '-axo', 'pid=,ppid=,command=').splitlines()]
    processes = {pid: parent for pid, parent, command in rows
                 if command.startswith(str(binary(name))) and '--type=' not in command}
    return [pid for pid, parent in processes.items() if parent not in processes]


def stop(name):
    for pid in pids(name):
        if windows:
            run('taskkill', '/PID', pid, '/T', '/F', check=False)
        else:
            run('kill', '-TERM', pid, check=False)
    time.sleep(3)
    # A visible Mac window can ask for confirmation on SIGTERM. The runner
    # has no interactive operator. Record a forced stop as a crash restart.
    if not windows:
        for pid in pids(name):
            record('forced restart after quit prompt ' + name)
            run('kill', '-KILL', pid, check=False)
        time.sleep(2)
    assert not pids(name), name


def record(step):
    assert hashlib.sha256(project.read_bytes()).hexdigest() == baseline
    print(step, baseline, flush=True)
    with (evidence / 'steps.txt').open('a') as output:
        print(step, baseline, file=output)


def capture(step):
    try:
        if windows:
            run('powershell.exe', '-NoProfile', '-NonInteractive', '-File', 'scripts/capture-window.ps1',
                old if step == 'before' else new, (evidence / (step + '.png')).resolve())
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
        if protocol:
            run('open', uri)
        else:
            run('open', '-n', bundle(name))
    time.sleep(5 if before else 12)
    after = pids(name)
    if len(after) != 1 or (before and before != after):
        capture('launch-failure')
    assert len(after) == 1 and (not before or before == after), (name, before, after)
    record('launch ' + (uri if protocol else name))


def uninstall(name):
    if windows:
        exe = next(bundle(name).glob('*ninstall*.exe'))
        # NSIS copies the uninstaller to a temporary location and returns
        # before the child exits. Let it resolve its own install directory.
        subprocess.run([exe, '/currentuser', '/S'], timeout=180, check=True)
        deadline = time.monotonic() + 120
        remaining = bundle(name) if name == new else binary(name)
        while remaining.exists() and time.monotonic() < deadline:
            time.sleep(1)
        if name == new:
            assert not remaining.exists(), remaining
            cache = Path(os.environ['LOCALAPPDATA']) / '@openmotiondesktop-updater'
            assert not cache.exists(), list(cache.iterdir())
            assert ps(r"Test-Path 'HKCU:\Software\Classes\openmotion'") == 'False'
            record('removed own protocol, cache and install directory')
    else:
        shutil.rmtree(bundle(name))
    assert not binary(name).exists(), binary(name)
    record('uninstall ' + name)


def check_version(expected):
    actual = (ps("(Get-Item -LiteralPath '" + str(binary(new)) + "').VersionInfo.ProductVersion")
              if windows else run('plutil', '-extract', 'CFBundleShortVersionString', 'raw', bundle(new) / 'Contents/Info.plist'))
    product = actual.split('+')[0]
    if windows:
        # Windows PE product versions have a fourth numeric build component.
        pieces = product.split('.')
        if len(pieces) == 4 and pieces[-1].isdigit():
            product = '.'.join(pieces[:3])
    assert product == expected, (actual, expected)
    if windows:
        for client, key in [(old, 'Open Design-release-stable-win'), (new, '4b7b26da-c89d-5897-9447-17d03df10979')]:
            uninstall = ps(rf"(Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{key}').UninstallString")
            assert str(bundle(client)).lower() in uninstall.lower(), client
    else:
        for client, identity in [(old, 'io.open-design.desktop'), (new, 'io.nexu.openmotion.desktop')]:
            assert run('plutil', '-extract', 'CFBundleIdentifier', 'raw', bundle(client) / 'Contents/Info.plist') == identity
            assert platform.machine() in run('lipo', '-archs', binary(client)).split()
            run('codesign', '--verify', '--deep', '--strict', bundle(client))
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
record('legacy installer verified ' + digest)
launch(old)
capture('before')
if windows:
    link = Path(os.environ['RUNNER_TEMP']) / 'alias'
    run('cmd', '/c', 'mklink', '/J', link, bundle(old))
    unrelated = link.parent / 'other-files'
    unrelated.mkdir()
    sentinel = unrelated / 'keep.txt'
    sentinel.write_text('preserve')
    for path in [bundle(old), apps, bundle(old) / 'nested', link, link / 'child', unrelated]:
        existed = path.exists()
        # NSIS requires /D last, with no surrounding quotes even for spaces.
        result = subprocess.run(f'"{candidate}" /S /currentuser /D={path}', timeout=90)
        assert path.exists() == existed, path
        assert sentinel.read_text() == 'preserve'
        if result.returncode != (44 if path == unrelated else 42):
            print('Unexpected installer exit', result.returncode, path,
                  'default installed', binary(new).exists(), 'overlap', (path / 'OpenDesign.exe').exists(), flush=True)
            print(ps("Get-WinEvent -FilterHashtable @{LogName='Application';Id=1000} -ErrorAction SilentlyContinue | Select-Object -First 3 | ForEach-Object { $_.Properties[0].Value; $_.Properties[3].Value; $_.Properties[6].Value }"))
            raise RuntimeError('Legacy directory was not cleanly rejected')
        record('blocked ' + path.name)
install(new, candidate)
check_version(version)
if windows:
    assert ps(r"Test-Path 'HKCU:\Software\Classes\openmotion'") == 'False'
    record('no protocol before first launch')
    empty = bundle(new) / 'empty'
    empty.mkdir()
    for path in (empty, bundle(new) / 'missing'):
        result = subprocess.run(f'"{candidate}" /S /currentuser /D={path}', timeout=90)
        assert result.returncode == 42, (result.returncode, path)
        assert path.exists() == (path == empty)
        record('blocked registered child ' + path.name)
    empty.rmdir()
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
if windows:
    subprocess.run([payload, '--updated', '/S'], check=True, timeout=240)
    record('silent updater completed in original directory')
else:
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

if windows:
    stop(new)
    uninstall(new)
    # Exercise the same Unicode destination a profile under Users would
    # supply, without changing the hosted account or creating new users.
    registration = r'HKCU:\Software\4b7b26da-c89d-5897-9447-17d03df10979'
    custom = Path(os.environ['RUNNER_TEMP']) / 'Users' / '\u6d4b\u8bd5 User' / 'AppData/Local/Programs/OpenDesign'
    custom.parent.mkdir(parents=True)
    assert not custom.exists() and not bundle(new).exists()
    # A registered destination can contain spaces independently of NSIS
    # command-line parsing. Exercise the real installer and updater there.
    ps(rf"New-Item -Path '{registration}' -Force | Out-Null; Set-ItemProperty -LiteralPath '{registration}' -Name InstallLocation -Value '{custom}'")
    for expected, argv in [(version, [candidate, '/currentuser', '/S']), (upgrade, [payload, '--updated', '/S'])]:
        subprocess.run(argv, check=True, timeout=240)
        assert not bundle(new).exists()
        executable = custom / 'OpenDesign.exe'
        assert executable.is_file(), executable
        actual = ps(f"(Get-Item -LiteralPath '{executable}').VersionInfo.ProductVersion")
        assert actual.split('.')[:3] == expected.split('.'), (expected, actual)
        assert ps(rf"(Get-ItemProperty -LiteralPath '{registration}').InstallLocation -eq '{custom}'") == 'True'
        record('Chinese and space path registered ' + expected)
    subprocess.run([next(custom.glob('*ninstall*.exe')), '/currentuser', '/S'], check=True, timeout=180)
    deadline = time.monotonic() + 120
    while custom.exists() and time.monotonic() < deadline:
        time.sleep(1)
    assert not custom.exists()
    record('removed custom installation')

    # Independently record how the pinned builder parses a raw /D with spaces.
    subprocess.run(f'"{candidate}" /currentuser /S /D={custom}', check=True, timeout=240)
    actual = ps(rf"[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-ItemProperty -LiteralPath '{registration}').InstallLocation))")
    import base64
    location = Path(base64.b64decode(actual).decode('utf8'))
    print('Raw /D registered', ascii(str(location)), 'requested', ascii(str(custom)), flush=True)
    assert (location / 'OpenDesign.exe').exists()
    if location == custom:
        record('raw /D matched requested path')
    else:
        record('WARNING raw /D differed from requested path')
        raise AssertionError('Raw /D path mismatch')
