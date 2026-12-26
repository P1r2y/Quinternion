"""Build the console's additional UI characters. Runtime users need no tools.

Run python scripts/console-font.py ChillRoundFRegular.ttf Xiaolai-Regular.ttf
with fonttools and brotli. Use the exact upstream releases linked in NOTICE.md.
"""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
assets = root / 'assets/type'
ui = ''.join((root / 'server' / f).read_text(encoding='utf-8')
             for f in ('admin.html', 'admin.js', 'admin.css'))
required = set(range(32, 127)) | {ord(c) for c in ui if ord(c) > 126}


def cmap(path):
    with TTFont(path) as font:
        return set(font.getBestCmap())


notices = {
    'ChillRound-OFL.txt': '51a5db198c2b62b0f352eb7e119e7a69044ec923d7b324bcb5fd25702a7e1453',
    'Xiaolai-OFL.txt': 'f158a89a7cb12d02131e31b12474b052ae5e3dc99be48068e8b2d2caa158dd73',
}
for name, expected in notices.items():
    if sha256((assets / name).read_bytes()).hexdigest() != expected:
        raise SystemExit('Review the upstream copyright and license in '+name)


def supplement(path, fingerprint, base, output, family):
    source = Path(path).read_bytes()
    if sha256(source).hexdigest() != fingerprint:
        raise SystemExit('Unexpected source font. Check its origin, version and license.')
    face = TTFont(BytesIO(source), recalcTimestamp=False)
    needed = required.difference(cmap(assets / base))
    missing = needed.difference(face.getBestCmap())
    if missing:
        raise SystemExit('Unsupported code points: '+str(sorted(missing)))
    # Keep copyright and license fields. Assign new names to the derivatives.
    for key, value in {1:family, 2:'Regular', 3:family+' Regular', 4:family,
                       6:family.replace(' ', '')+'-Regular', 16:family, 17:'Regular'}.items():
        face['name'].removeNames(nameID=key)
        face['name'].setName(value, key, 3, 1, 0x409)
    options = subset.Options()
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17]
    options.hinting = False
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=needed)
    subsetter.subset(face)
    face.flavor = 'woff2'
    dest = assets / output
    face.save(dest)
    face.close()
    with TTFont(dest) as saved:
        if needed.difference(saved.getBestCmap()):
            raise SystemExit('Incomplete subset')
        names = saved['name']
        if names.getDebugName(1) != family or not all(names.getDebugName(i) for i in (0, 13, 14)):
            raise SystemExit('Missing copyright, license information or renamed family')
    print(output, len(needed), 'added code points,', dest.stat().st_size, 'bytes')


supplement(sys.argv[1], '7ccfc2cd0e971edeac7f65516df8db379f0f84d0d8ff79ee4dfe377956418d3b',
           'Interface.woff2', 'Console.woff2', 'Quinternion Console Round')
supplement(sys.argv[2], 'e2f68daf0e72777a8cf58bc83de1b98634b251e537ddbfca24b0ae50d1802da2',
           'Heading.woff2', 'ConsoleHand.woff2', 'Quinternion Console Hand')

# CI checks this manifest without requiring a Python font toolchain.
names = ['Interface.woff2', 'Heading.woff2', 'Console.woff2', 'ConsoleHand.woff2']
coverage = {name: cmap(assets / name) for name in names}
common = ((coverage[names[0]] | coverage[names[2]]) &
          (coverage[names[1]] | coverage[names[3]]))
manifest = {
    'sha256': {**{name: sha256((assets / name).read_bytes()).hexdigest() for name in names}, **notices},
    'characters': ''.join(chr(n) for n in sorted(common) if n >= 32)
}
(root / 'scripts/console-glyphs.json').write_text(
    json.dumps(manifest, ensure_ascii=False, indent=2)+'\n', encoding='utf-8', newline='\n')
