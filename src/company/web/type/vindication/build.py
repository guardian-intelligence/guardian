"""Average glyph samples, trace outlines, solve spacing, emit OTF + WOFF2."""
import sys, os, glob, pickle, collections
import numpy as np, cv2, potrace
from skimage.morphology import skeletonize
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.ttLib import TTFont

src, out = sys.argv[1], sys.argv[2]
THR = float(os.environ.get('THR', '0.5'))
MINN = int(os.environ.get('MINN', '6'))
# Microfilm blooms: its stems measure ~0.22 of the x-height where the paper
# copy's are ~0.15. THIN (scan px per side) takes the bloom back off; MINHALF
# is the half-width no stroke may fall below, so hairlines survive it.
THIN = float(os.environ.get('THIN', '0'))
MINHALF = float(os.environ.get('MINHALF', '1.9'))
W, H, BASE, LEFT = 260, 280, 190, 50
UP = 4
sp = pickle.load(open(os.path.join(src, 'spacing.pkl'), 'rb'))
XH = float(np.median(sp['xheights']))
S = 430.0 / XH   # font units per scan px

def shift(img, dx, dy):
    return cv2.warpAffine(img, np.float32([[1, 0, dx], [0, 1, dy]]), (img.shape[1], img.shape[0]))

def consensus(stack):
    st = stack.astype(np.float32) / 255
    keep = np.arange(len(st)); cur = st.copy()
    for it in range(3):
        ref = cur[keep].mean(0)
        refp = cv2.copyMakeBorder(ref, 5, 5, 5, 5, cv2.BORDER_CONSTANT, value=0)
        scores = np.zeros(len(st))
        for i in range(len(st)):
            res = cv2.matchTemplate(refp, st[i], cv2.TM_CCORR_NORMED)
            _, mx, _, loc = cv2.minMaxLoc(res)
            cur[i] = shift(st[i], loc[0] - 5, loc[1] - 5); scores[i] = mx
        order = np.argsort(-scores)
        keep = order[:max(MINN, int(len(st) * 0.6))]
    return cur[keep].mean(0), len(keep)

def trace(D, thr=None, extra=0.0):
    thr = THR if thr is None else thr
    big = cv2.resize(D, None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), 2.0)
    bm = big > thr
    if THIN > 0:
        dist = cv2.distanceTransform(bm.astype(np.uint8), cv2.DIST_L2, 5)
        k = int(round(MINHALF * UP)) * 2 + 1
        guard = cv2.dilate(skeletonize(bm).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))) > 0
        thin = ((dist > (THIN + extra) * UP) | (guard & bm)).astype(np.float32)
        bm = cv2.GaussianBlur(thin, (0, 0), 2.2) > 0.5
    # drop specks
    n, lab, stats, _ = cv2.connectedComponentsWithStats(bm.astype(np.uint8), connectivity=8)
    if n <= 1: return None
    biggest = stats[1:, 4].max()
    for i in range(1, n):
        if stats[i, 4] < max(40 * UP, 0.03 * biggest): bm[lab == i] = False
    ys, xs = np.nonzero(bm)
    if len(xs) == 0: return None
    return bm, xs.min() / UP, (xs.max() + 1) / UP, ys.min() / UP, (ys.max() + 1) / UP

def heights(stack):
    rows = (stack > 110).any(axis=2)
    tops = np.array([np.argmax(r) if r.any() else BASE for r in rows])
    return BASE - tops
def modes(cls):
    h = heights(np.load(os.path.join(src, f'g_{ord(cls):04x}.npy')))
    return float(np.median(h[h > XH * 1.3])), float(np.median(h[(h > XH * 0.9) & (h <= XH * 1.3)]))
pairs = [modes(c) for c in 'TAEH']
CAPH = float(np.median([p[0] for p in pairs])); SCH = float(np.median([p[1] for p in pairs]))
print('cap px', CAPH, 'smallcap px', SCH, 'x px', XH)
glyph = {}
RARE = set('KUYXQJVZGLDP')
for f in sorted(glob.glob(os.path.join(src, 'g_*.npy'))):
    cls = ''.join(chr(int(h, 16)) for h in os.path.basename(f)[2:-4].split('_'))
    stack = np.load(f)
    if cls in ('ff', '&', '*', '”', '“', '(', ')', 'J', 'V', '[', ']'): continue            # OCR files ffi under ff; too few true samples
    if len(cls) == 1 and cls.isdigit():
        fol = os.path.join(os.path.dirname(src.rstrip('/')), 's_folio', os.path.basename(f))
        if not os.path.exists(fol): continue
        stack = np.load(fol)
    variants = [(cls, stack)]
    if len(cls) == 1 and cls.isupper():
        hts = heights(stack)
        variants = [(cls, stack[np.abs(hts - CAPH) <= 7]), (cls + '.sc', stack[np.abs(hts - SCH) <= 7])]
    for vcls, vstack in variants:
        if len(vstack) < (2 if vcls[0] in RARE else MINN): continue
        D, n = consensus(vstack)
        # Page numbers are inked heavier than the text; trace them lighter to match.
        t = trace(D, extra=1.6 if vcls.isdigit() else 0.0)
        if t is None: continue
        glyph[vcls] = dict(D=D, n=n, bm=t[0], x0=t[1], x1=t[2], y0=t[3], y1=t[4])

# capitals the book never sets at text size: scale the lowercase twin up to
# cap height and thin the strokes back (provisional until a better source).
for capc, low in (('V', 'v'), ('X', 'x'), ('Z', 'z')):
    if capc in glyph or low not in glyph: continue
    k = CAPH / XH
    M = np.float32([[k, 0, LEFT * (1 - k)], [0, k, BASE * (1 - k)]])
    D = cv2.warpAffine(glyph[low]['D'], M, (W, H), flags=cv2.INTER_CUBIC)
    D = cv2.erode(D, np.ones((3, 3), np.uint8)); D = cv2.erode(D, np.ones((1, 3), np.uint8))
    t = trace(D)
    if t: glyph[capc] = dict(D=D, n=0, bm=t[0], x0=t[1], x1=t[2], y0=t[3], y1=t[4])
for capc in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
    if capc in glyph or capc + '.sc' not in glyph: continue
    k = CAPH / SCH
    M = np.float32([[k, 0, LEFT * (1 - k)], [0, k, BASE * (1 - k)]])
    D = cv2.warpAffine(glyph[capc + '.sc']['D'], M, (W, H), flags=cv2.INTER_CUBIC)
    D = cv2.erode(D, np.ones((3, 3), np.uint8))
    t = trace(D)
    if t: glyph[capc] = dict(D=D, n=0, bm=t[0], x0=t[1], x1=t[2], y0=t[3], y1=t[4])
# small capitals the book never sets: scale the full capital down to small-cap
# height and thicken the strokes back (provisional, like the block above).
for capc in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
    if capc + '.sc' in glyph or capc not in glyph: continue
    k = SCH / CAPH
    M = np.float32([[k, 0, LEFT * (1 - k)], [0, k, BASE * (1 - k)]])
    D = cv2.warpAffine(glyph[capc]['D'], M, (W, H), flags=cv2.INTER_AREA)
    D = cv2.dilate(D, np.ones((3, 3), np.uint8))
    t = trace(D)
    if t: glyph[capc + '.sc'] = dict(D=D, n=0, bm=t[0], x0=t[1], x1=t[2], y0=t[3], y1=t[4])
# --- spacing: gap(a,b) = rsb[a] + lsb[b], least squares, gauge lsb[o]=rsb[o]
# gaps were measured on raw component extents; correct to the traced extents
# via each class's (traced x0 - LEFT) and (traced width) is close enough.
classes = sorted(glyph)
idx = {c: i for i, c in enumerate(classes)}; N = len(classes)
rows, rhs, wts = [], [], []
for (a, b), g in sp['gaps'].items():
    if a in idx and b in idx and len(g) >= 3 and not (a.isupper() or b.isupper()):
        r = np.zeros(2 * N); r[idx[a]] = 1; r[N + idx[b]] = 1
        rows.append(r); rhs.append(float(np.median(g))); wts.append(min(len(g), 30) ** 0.5)
r = np.zeros(2 * N); r[idx['o']] = 1; r[N + idx['o']] = -1; rows.append(r); rhs.append(0); wts.append(100)
for i in range(2 * N):   # weak prior toward a typical bearing so unseen classes stay sane
    r = np.zeros(2 * N); r[i] = 1; rows.append(r); rhs.append(7.0); wts.append(0.05)
A = np.array(rows) * np.array(wts)[:, None]; bvec = np.array(rhs) * np.array(wts)
sol = np.linalg.lstsq(A, bvec, rcond=None)[0]
rsb = {c: sol[idx[c]] for c in classes}; lsb = {c: sol[N + idx[c]] for c in classes}
wg = [g - rsb[a] - lsb[b] for a, b, g in sp['wordgaps'] if a in idx and b in idx]
space_px = float(np.percentile(wg, 12)) if wg else XH * 0.6

NAMES = {'.': 'period', ',': 'comma', ';': 'semicolon', ':': 'colon', '?': 'question', '!': 'exclam',
         "'": 'quotesingle', '-': 'hyphen', '—': 'emdash', '(': 'parenleft', ')': 'parenright', '*': 'asterisk',
         '&': 'ampersand', '[': 'bracketleft', ']': 'bracketright', '“': 'quotedblleft', '”': 'quotedblright',
         '"': 'quotedbl', 'ſ': 'longs', '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
         '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine'}
def gname(cls):
    if cls.endswith('.sc'): return cls
    if len(cls) > 1: return '_'.join(NAMES.get(c, c) for c in cls)
    return NAMES.get(cls, cls)

order = ['.notdef', 'space']; cmap = {32: 'space', 0xA0: 'space'}; charstrings = {}; metrics = {}
def emptycs(adv):
    pen = T2CharStringPen(adv, None); return pen.getCharString()
adv_space = round(space_px * S * 0.9)
charstrings['.notdef'] = emptycs(500); metrics['.notdef'] = (500, 0)
charstrings['space'] = emptycs(adv_space); metrics['space'] = (adv_space, 0)
report = []
used = {}
for cls in classes:
    g = glyph[cls]; name = gname(cls)
    l = max(lsb[cls], -6); rr = max(rsb[cls], -12)
    base = cls[0]
    if base in '!?:;': l = min(l, 9.0)
    if base.isupper() or base.isdigit(): l = float(np.clip(l, 5, 10)); rr = float(np.clip(rr, 5, 10))
    if cls.endswith('.sc'): l, rr = 7.0, 7.0
    if cls == 'j': l = -3.0
    if cls in ('f', 'ſ'): rr = -9.0   # the hook overhangs its neighbour in the original
    used[cls] = (l, rr)
    # The ink shrank; give back part of it as fit, the rest stays as air.
    l += THIN * 0.4; rr += THIN * 0.4
    adv = round((l + (g['x1'] - g['x0']) + rr) * S)
    pen = T2CharStringPen(adv, None)
    bmp = potrace.Bitmap(~g['bm'])
    for curve in bmp.trace(turdsize=8, alphamax=1.0, opticurve=True, opttolerance=float(os.environ.get("OPT", "0.4"))):
        tx = lambda p: (round((p.x / UP - g['x0'] + l) * S), round((BASE - p.y / UP) * S))
        pen.moveTo(tx(curve.start_point))
        for seg in curve.segments:
            if seg.is_corner:
                pen.lineTo(tx(seg.c)); pen.lineTo(tx(seg.end_point))
            else:
                pen.curveTo(tx(seg.c1), tx(seg.c2), tx(seg.end_point))
        pen.closePath()
    charstrings[name] = pen.getCharString(); metrics[name] = (adv, round(l * S)); order.append(name)
    if len(cls) == 1: cmap[ord(cls)] = name
    report.append((cls, g['n'], round(l, 1), round(rr, 1), adv))
if 'quotesingle' in metrics: cmap[0x2019] = 'quotesingle'
if 'quotedblright' in metrics and 0x22 not in cmap: cmap[0x22] = 'quotedblright'
if 'hyphen' in metrics: cmap[0x2010] = 'hyphen'

asc = round(max((BASE - glyph[c]['y0']) for c in 'dlbhk' if c in glyph) * S)
desc = -round(max((glyph[c]['y1'] - BASE) for c in 'pqgy' if c in glyph) * S)
cap = round((BASE - glyph['H']['y0']) * S) if 'H' in glyph else 650
fb = FontBuilder(1000, isTTF=False)
fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap)
fam = os.environ.get('FAMILY', 'Vindication')
fb.setupCFF(fam.replace(' ', '') + '-Regular', {'FullName': fam}, charstrings, {})
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=asc + 60, descent=desc - 40)
fb.setupNameTable({'familyName': fam, 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=asc + 60, sTypoDescender=desc - 40, sTypoLineGap=0, usWinAscent=asc + 60,
            usWinDescent=-(desc - 40), sxHeight=430, sCapHeight=cap, fsSelection=0x40 | 0x80)
fb.setupPost()
ligs = [c for c in classes if len(c) > 1 and not c.endswith('.sc')]
scs = [c for c in classes if c.endswith('.sc')]
std = [c for c in ligs if 'ſ' not in c and c not in ('ct', 'st')]
hist = [c for c in ligs if c in ('ct', 'st')]
longs = [c for c in ligs if 'ſ' in c]
def rules(lst):
    return '\n'.join(f"  sub {' '.join(gname(ch) for ch in c)} by {gname(c)};" for c in sorted(lst, key=len, reverse=True))
fea = ''
kerns = []
for (a, b), gp in sp['gaps'].items():
    if a in used and b in used and len(gp) >= 5 and not (a[0].isupper() and b[0].isupper()) and b[0] not in ';:?!' and a[0] not in ';:?!' and a not in ('f', 'ſ'):
        k = float(np.median(gp)) - (used[a][1] + used[b][0])
        if abs(k) >= 2.0: kerns.append((len(gp), a, b, int(round(np.clip(k, -22, 5) * S))))
kerns.sort(reverse=True); kerns = kerns[:260]
if 'f' in used: kerns.append((0, 'f', 'f', int(round(-3 * S))))
for a in ('f', 'ſ'):
    if a not in used: continue
    for b in list('bhklij') + ['?', '!', "'", ':', ';', 'T', 'I', 'A', 'B', 'W', 'S']:
        if b in used: kerns.append((0, a, b, int(round(11 * S))))
if std: fea += f"feature liga {{\n{rules(std + longs)}\n}} liga;\n"
if hist: fea += f"feature dlig {{\n{rules(hist)}\n}} dlig;\n"
if 'longs' in metrics:
    fea += "feature hist {\n  sub s by longs;\n} hist;\n"
if scs:
    fea += "feature smcp {\n" + ''.join(f"  sub {c[0].lower()} by {c};\n" for c in scs if c[0].lower() in glyph) + "} smcp;\n"
    fea += "feature c2sc {\n" + ''.join(f"  sub {c[0]} by {c};\n" for c in scs if c[0] in glyph) + "} c2sc;\n"
if kerns:
    fea += "feature kern {\n" + ''.join(f"  pos {gname(a)} {gname(b)} {k};\n" for _, a, b, k in kerns) + "} kern;\n"
print('kern pairs', len(kerns), [(a + b, k) for _, a, b, k in kerns[:40]])
if fea: addOpenTypeFeaturesFromString(fb.font, fea)
os.makedirs(out, exist_ok=True)
otf = os.path.join(out, fam.replace(' ', '') + '.otf'); fb.save(otf)
f = TTFont(otf); f.flavor = 'woff2'; w2 = otf[:-4] + '.woff2'; f.save(w2)
print('xheight px', XH, 'S', round(S, 2), 'asc', asc, 'desc', desc, 'cap', cap, 'space', adv_space)
print('glyphs', len(order), 'otf', os.path.getsize(otf), 'woff2', os.path.getsize(w2))
print('ligatures', ligs)
print(' '.join(f'{c}({n};{l}/{r};{a})' for c, n, l, r, a in report))
have = set(c for c in classes if len(c) == 1)
print('U heights', {k: round(BASE - v['y0'], 1) for k, v in glyph.items() if k[0] in 'UT'})
print('smallcaps', ''.join(c[0] for c in scs))
print('missing', ''.join(sorted(set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789,.;:?!\'-—()*&"') - have - {'"'})))
# contact sheet of consensus densities for eyeballing
tiles = [np.hstack([(255 - glyph[c]['D'] * 255).clip(0, 255).astype(np.uint8), 255 - glyph[c]['bm'][::UP, ::UP].astype(np.uint8) * 255]) for c in classes]
cols = 6; rowsimg = []
for i in range(0, len(tiles), cols):
    row = tiles[i:i + cols] + [np.full_like(tiles[0], 255)] * (cols - len(tiles[i:i + cols]))
    rowsimg.append(np.hstack(row))
cv2.imwrite(os.path.join(out, 'contact.png'), np.vstack(rowsimg))
