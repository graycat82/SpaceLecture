"""Reference lunar pole and prime meridian from the NAIF text kernel."""
import json
from pathlib import Path
import spiceypy as spice

spice.furnsh('reports/pck00011.tpc')
rows = []
for day in [-36524, -10000, 0, 9000, 36500]:
    for phase in range(8):
        tt = day + 27.32166 * phase / 8
        matrix = spice.pxform('IAU_MOON', 'J2000', tt * 86400)
        rows.append([tt, *matrix[:, 0], *matrix[:, 2]])
Path('tests/fixtures/lunar-axes.json').write_text(
    '[\n' + ',\n'.join(json.dumps(row) for row in rows) + '\n]\n', encoding='utf8')
