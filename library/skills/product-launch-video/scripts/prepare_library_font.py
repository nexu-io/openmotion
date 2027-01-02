"""Explicit Library-only font setup: verify immutable source bytes before installation."""
from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen
import os
import tempfile

URL = ('https://raw.githubusercontent.com/BNB-LG/product-launch-video/'
       'cbd261dc7355ed3a49a2aabb0afc0a11b0cbcd80/'
       'skills/product-launch-video/assets/NotoSansSC.ttf')
EXPECTED_SIZE = 17772300
EXPECTED_SHA256 = 'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'
TARGET = Path(__file__).resolve().parents[1] / 'assets' / 'NotoSansSC.ttf'


def valid(data: bytes) -> bool:
    return len(data) == EXPECTED_SIZE and sha256(data).hexdigest() == EXPECTED_SHA256


def main() -> None:
    if TARGET.is_symlink():
        raise SystemExit('Refusing a symlink target.')
    if TARGET.exists():
        if not TARGET.is_file() or TARGET.stat().st_size != EXPECTED_SIZE or not valid(TARGET.read_bytes()):
            raise SystemExit('Existing font does not match the pinned file; verify it before replacing.')
        print('Existing font verified.')
        return
    with urlopen(URL, timeout=45) as response:
        if response.geturl() != URL:
            raise SystemExit('Unexpected font download redirect.')
        data = response.read(EXPECTED_SIZE + 1)
    if not valid(data):
        raise SystemExit('Font size or SHA-256 did not match; nothing installed.')
    fd, name = tempfile.mkstemp(prefix='.font-', dir=TARGET.parent)
    try:
        with os.fdopen(fd, 'wb') as out:
            out.write(data)
        os.link(name, TARGET)  # atomic, no overwrite even if another process races
    finally:
        Path(name).unlink(missing_ok=True)
    print('Pinned Noto Sans SC font verified and installed.')


if __name__ == '__main__':
    main()
