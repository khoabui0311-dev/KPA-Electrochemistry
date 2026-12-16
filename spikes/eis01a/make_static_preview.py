"""Optional developer-only asset generation. Not imported by the application.
Requires matplotlib only to regenerate a static F05 illustration; no runtime dependency.
"""
import json
from pathlib import Path
import math
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

HERE = Path(__file__).resolve().parent
raw = json.loads((HERE.parents[1] / 'fixtures/spec/eis_v01_known_answers.json').read_text())
rows = next(c['rows'] for c in raw['cases'] if c['id'] == 'F05')
f = [r['f_Hz'] for r in rows]
x = [r['Z_re_ohm'] for r in rows]
y = [r['Z_im_ohm'] for r in rows]
plt.rcParams.update({'svg.fonttype': 'none', 'svg.hashsalt': 'eis01a-f05', 'font.family': 'DejaVu Sans', 'font.size': 10, 'axes.spines.top': False, 'axes.spines.right': False, 'axes.labelcolor': '#172b3b', 'xtick.color': '#526779', 'ytick.color': '#526779', 'axes.titlesize': 12})
fig = plt.figure(figsize=(10.5, 4.7), layout='constrained')
gs = fig.add_gridspec(2, 2, width_ratios=[1.15, 1])
ax = fig.add_subplot(gs[:,0]); mag = fig.add_subplot(gs[0,1]); phase = fig.add_subplot(gs[1,1], sharex=mag)
for a in (ax, mag, phase):
    a.grid(True, color='#d9e2e8', linewidth=.65); a.set_axisbelow(True)
style = {'color':'#086f72', 'marker':'o', 'markersize':4.5, 'linewidth':1.5}
ax.plot(x, [-v for v in y], **style); ax.set_aspect('equal', adjustable='box'); ax.set_xlabel("Z′ (Ω)"); ax.set_ylabel("−Z″ (Ω)"); ax.set_title('Nyquist', loc='left'); ax.set_xlim(0,110); ax.set_ylim(-5,58)
mag.loglog(f, [math.hypot(a,b) for a,b in zip(x,y)], **style); mag.set_ylabel('|Z| (Ω)'); mag.set_title('Bode', loc='left'); mag.tick_params(labelbottom=False)
phase.semilogx(f, [math.degrees(math.atan2(b,a)) for a,b in zip(x,y)], **style); phase.set_ylabel('Phase (°)'); phase.set_xlabel('Frequency (Hz)')
fig.savefig(HERE / 'web/preview.svg', metadata={'Date':None,'Creator':'KPA EIS-01A static synthetic illustration'})

# Remove external DTD declaration; SVG needs no remote resource.
path = HERE / 'web/preview.svg'
svg = path.read_text()
start = svg.find('<!DOCTYPE svg')
if start >= 0:
    svg = svg[:start] + svg[svg.index('>', start) + 1:]
path.write_text(svg)
