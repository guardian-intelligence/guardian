"""Cut glyph samples out of full-res page scans using chOCR boxes.

Per accepted glyph: an ink-density tile registered to a baseline fitted from
the line's own flat-bottomed letters, plus intra-word gaps for spacing.
"""
import sys, os, pickle, glob, collections
import numpy as np, cv2

LAB = os.path.dirname(os.path.abspath(__file__))
pages = pickle.load(open(os.path.join(LAB, 'chocr.pkl'), 'rb'))
W, H, BASE, LEFT = 260, 280, 190, 50
FLAT = set('acemnrsuvwxzihkldbtAEFHIKLMNPRTXZ')
LIGS = {'fi','fl','ff','ffi','ffl','ct','ſt','ſi','ſh','ſſ','ſl','ſb','ſk','ſſi','st','fh'}
TARGET = set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZſ0123456789,.;:?!\'-—()*&[]“”"')
CAP = 220
samples = collections.defaultdict(list)   # cls -> [(tile uint8, yoff)]
gaps = collections.defaultdict(list)      # (a,b) -> [px]
wordgaps = []
xheights = []

def process(path):
    n = int(os.path.basename(path)[1:-4])
    if n not in pages: return
    gray = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
    if gray is None: return
    blur = cv2.GaussianBlur(gray, (0, 0), 1.2)
    body = [l for l in pages[n] if 150 <= l['xsize'] <= 195 and len(l['words']) >= 3]
    if not body: return
    x0 = min(l['bbox'][0] for l in body); x1 = max(l['bbox'][2] for l in body)
    y0 = min(l['bbox'][1] for l in body); y1 = max(l['bbox'][3] for l in body)
    region = blur[y0:y1, x0:x1]
    thr, _ = cv2.threshold(region, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    paper = float(np.percentile(region, 90)); ink = float(np.percentile(region, 2))
    binary = (blur < thr).astype(np.uint8)
    ncc, lab, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
    for line in body:
        items = []  # per char: (word_index, ch, ccset, bbox of mask)
        for wi, word in enumerate(line['words']):
            if word['conf'] < 80: continue
            for ci, (ch, (cx0, cy0, cx1, cy1), conf) in enumerate(word['chars']):
                if cx1 - cx0 < 4 or cy1 - cy0 < 4: continue
                sub = lab[cy0:cy1, cx0:cx1]
                ids, counts = np.unique(sub[sub > 0], return_counts=True)
                main = [(i, c) for i, c in zip(ids, counts) if c >= 12]
                items.append(dict(wi=wi, ci=ci, ch=ch, conf=conf, box=(cx0, cy0, cx1, cy1), ccs=main))
        # group consecutive chars (same word) that share a component
        groups = []
        for it in items:
            if groups and groups[-1][-1]['wi'] == it['wi'] and groups[-1][-1]['ci'] == it['ci'] - 1 \
               and {i for i, _ in groups[-1][-1]['ccs']} & {i for i, _ in it['ccs']}:
                groups[-1].append(it)
            else:
                groups.append([it])
        glyphs = []
        for g in groups:
            cls = ''.join(it['ch'] for it in g)
            if len(g) == 1:
                if cls not in TARGET or g[0]['conf'] < (95 if cls.islower() else 88): continue
            elif cls not in LIGS or min(it['conf'] for it in g) < 90: continue
            bx0 = min(it['box'][0] for it in g) - 4; by0 = min(it['box'][1] for it in g) - 4
            bx1 = max(it['box'][2] for it in g) + 4; by1 = max(it['box'][3] for it in g) + 4
            ids = {i for it in g for i, _ in it['ccs']}
            ok = True; mx0 = my0 = 10**9; mx1 = my1 = -1
            for i in ids:
                sx, sy, sw, sh, area = stats[i]
                if sx < bx0 or sy < by0 or sx + sw > bx1 or sy + sh > by1: ok = False
                mx0 = min(mx0, sx); my0 = min(my0, sy); mx1 = max(mx1, sx + sw); my1 = max(my1, sy + sh)
            if mx1 < 0 or mx1 - mx0 > 260: continue
            glyphs.append(dict(cls=cls, ids=ids, m=(mx0, my0, mx1, my1), wi=g[0]['wi'], c0=g[0]['ci'], c1=g[-1]['ci'], ok=ok))
        # baseline: robust line through bottoms of flat-bottomed letters
        pts = [((g['m'][0] + g['m'][2]) / 2, g['m'][3]) for g in glyphs if g['cls'] in FLAT and g['ok']]
        if len(pts) < 8: continue
        px = np.array([p[0] for p in pts]); py = np.array([p[1] for p in pts])
        a, b = np.polyfit(px, py, 1)
        for _ in range(2):
            r = py - (a * px + b); keep = np.abs(r - np.median(r)) < 5
            if keep.sum() < 6: break
            a, b = np.polyfit(px[keep], py[keep], 1)
        xs = [g['m'][3] - g['m'][1] for g in glyphs if g['cls'] in set('acemnorsuvwxz') and g['ok']]
        if xs: xheights.append(float(np.median(xs)))
        prev = None
        for g in glyphs:
            mx0, my0, mx1, my1 = g['m']
            base = a * (mx0 + mx1) / 2 + b
            if prev is not None and prev['wi'] == g['wi'] and prev['c1'] == g['c0'] - 1:
                gaps[(prev['cls'], g['cls'])].append(mx0 - prev['m'][2])
            elif prev is not None and prev['wi'] == g['wi'] - 1:
                wordgaps.append((prev['cls'], g['cls'], mx0 - prev['m'][2]))
            prev = g
            if not g['ok']: continue
            if len(samples[g['cls']]) >= CAP: continue
            ty0 = int(round(base)) - BASE; tx0 = mx0 - LEFT
            if ty0 < 0 or tx0 < 0 or ty0 + H > gray.shape[0] or tx0 + W > gray.shape[1]: continue
            if mx1 - mx0 > W - LEFT - 10 or my0 < ty0 + 2 or my1 > ty0 + H - 2: continue
            tile = gray[ty0:ty0 + H, tx0:tx0 + W].astype(np.float32)
            dens = np.clip((paper - tile) / max(paper - ink, 1), 0, 1)
            mask = np.isin(lab[ty0:ty0 + H, tx0:tx0 + W], list(g['ids'])).astype(np.uint8)
            mask = cv2.dilate(mask, np.ones((7, 7), np.uint8))
            samples[g['cls']].append(((dens * mask * 255).astype(np.uint8), base - round(base)))

files = sorted(glob.glob(sys.argv[1] + '/n*.jpg'), key=lambda p: (int(os.path.basename(p)[1:-4]) * 7919) % 1000)
for i, f in enumerate(files):
    process(f)
out = sys.argv[2]; os.makedirs(out, exist_ok=True)
for cls, lst in samples.items():
    if not lst: continue
    np.save(os.path.join(out, 'g_' + '_'.join(f'{ord(c):04x}' for c in cls) + '.npy'), np.stack([t for t, _ in lst]))
pickle.dump(dict(gaps=dict(gaps), wordgaps=wordgaps, xheights=xheights), open(os.path.join(out, 'spacing.pkl'), 'wb'))
print('pages', len(files), 'xheight', np.median(xheights))
print(' '.join(f'{c}:{len(l)}' for c, l in sorted(samples.items(), key=lambda kv: -len(kv[1]))))
