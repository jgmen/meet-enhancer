"""Chrome Web Store build: a minified copy of extension/ zipped into dist/.

Minification only (no obfuscation): esbuild removes whitespace and comments and shortens local
names; top-level names shared between the extension's scripts are kept. The Canvas (canvas/) is
already minified by Vite and is copied as is.

  python3 scripts/build-store.py [--server https://<worker>.workers.dev | --server off]

The rooms server comes from extension/room-config.js; when that is a local server (the dev
build), the package gets the published Worker instead, so a 127.0.0.1 address never ships.
--server replaces it in the build only (the source is not changed); --server off builds without
realtime.
"""
from pathlib import Path
import argparse, hashlib, json, re, shutil, subprocess, tempfile, zipfile

root = Path(__file__).resolve().parents[1]
source = root / 'extension'
esbuild = root / 'server' / 'node_modules' / '.bin' / 'esbuild'
PUBLISHED_SERVER = 'https://meet-enhancer-rooms.joaogmendess19.workers.dev'

parser = argparse.ArgumentParser()
parser.add_argument('--server', default=None, help='rooms server for the build (default: the one in room-config.js; "off" disables)')
args = parser.parse_args()
if not esbuild.exists():
    raise SystemExit('esbuild not found: run "npm --prefix server install" first')
if args.server not in (None, 'off') and not re.fullmatch(r'https://[A-Za-z0-9.-]+(:\d+)?', args.server.rstrip('/')):
    raise SystemExit('--server must be an https origin, e.g. https://meet-enhancer-rooms.you.workers.dev')

version = json.loads((source / 'manifest.json').read_text())['version']
build = Path(tempfile.mkdtemp(prefix='meet-enhancer-store-')) / 'extension'
shutil.copytree(source, build, ignore=shutil.ignore_patterns('README.md', '*.map', '.DS_Store'))
# Only what is committed: a local file left in extension/ (an image being worked on, a stray build)
# never reaches the store package. Commit first, then build.
tracked = set(subprocess.run(['git', 'ls-files', '-z', 'extension'], cwd=root, check=True, capture_output=True).stdout.decode().split('\0'))
skipped = []
for path in sorted(p for p in build.rglob('*') if p.is_file()):
    if f'extension/{path.relative_to(build).as_posix()}' not in tracked:
        skipped.append(path.relative_to(build).as_posix()); path.unlink()

config = build / 'room-config.js'
text = config.read_text()
match = re.search(r"server:\s*'([^']*)',", text)
if not match:
    raise SystemExit('room-config.js: server not found')
server = match.group(1)
local = re.match(r'http://(localhost|127\.0\.0\.1)[:/]', server + '/')
if args.server is not None or local:
    server = PUBLISHED_SERVER if args.server is None else '' if args.server == 'off' else args.server.rstrip('/')
    config.write_text(text[:match.start()] + f"server: '{server}'," + text[match.end():])

def minify(path):
    # The loader (js/css) follows the file extension.
    subprocess.run([str(esbuild), str(path), '--minify', '--target=chrome116',
                    '--legal-comments=none', '--log-level=warning', f'--outfile={path}', '--allow-overwrite'], check=True)

before = after = 0
for path in sorted(build.glob('*.js')) + sorted(build.glob('*.css')):
    size = path.stat().st_size
    minify(path)
    before += size; after += path.stat().st_size

# Extension pages: drop comments and indentation (no inline scripts or <pre> in them).
for path in sorted(build.glob('*.html')):
    html = path.read_text()
    size = len(html.encode())
    html = re.sub(r'<!--.*?-->', '', html, flags=re.S)
    html = re.sub(r'>\s+<', '><', html)
    html = re.sub(r'\s{2,}', ' ', html).strip()
    path.write_text(html)
    before += size; after += len(html.encode())

(build / 'manifest.json').write_text(json.dumps(json.loads((build / 'manifest.json').read_text()), separators=(',', ':')))

dest = root / 'dist' / f'meet-enhancer-{version}.zip'
dest.parent.mkdir(exist_ok=True)
files = sorted(p for p in build.rglob('*') if p.is_file())
with zipfile.ZipFile(dest, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for p in files:
        info = zipfile.ZipInfo(p.relative_to(build).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED; info.external_attr = 0o644 << 16
        z.writestr(info, p.read_bytes(), compresslevel=9)

unpacked = root / 'dist' / f'meet-enhancer-{version}'
shutil.rmtree(unpacked, ignore_errors=True)
shutil.copytree(build, unpacked)
shutil.rmtree(build.parent, ignore_errors=True)

print(json.dumps({
    'version': version, 'zip': str(dest.relative_to(root)), 'zipBytes': dest.stat().st_size,
    'sha256': hashlib.sha256(dest.read_bytes()).hexdigest(), 'files': len(files),
    'extensionCode': {'beforeBytes': before, 'afterBytes': after},
    'server': server or None, 'unpacked': str(unpacked.relative_to(root)),
    'skippedNotCommitted': skipped,
}, indent=2))
