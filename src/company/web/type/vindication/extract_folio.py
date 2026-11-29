"""Digits from folios, by geometry alone: find the running-head band, split
its components into the title run and the folio, and label the folio's
digits from the leaf index (printed page = leaf - 19)."""
import sys, os, glob, collections
import numpy as np, cv2
W, H, BASE, LEFT = 260, 280, 190, 50
OFF = 19
samples = collections.defaultdict(list); used = 0
for f in sorted(glob.glob(sys.argv[1] + '/n*.jpg')):
    n = int(os.path.basename(f)[1:-4]); folio = str(n - OFF)
    gray = cv2.imread(f, cv2.IMREAD_GRAYSCALE); blur = cv2.GaussianBlur(gray, (0, 0), 1.2)
    X0, X1, Y0, Y1 = 450, 4450, 450, 1900
    region = blur[Y0:Y1, X0:X1]
    thr, _ = cv2.threshold(region, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    binr = (region < thr).astype(np.uint8)
    ncc, lab0, st, _ = cv2.connectedComponentsWithStats(binr, connectivity=8)
    good = [i for i in range(1, ncc) if 250 <= st[i][4] <= 9000 and 45 <= st[i][3] <= 175 and 12 <= st[i][2] <= 170]
    if len(good) < 20: continue
    # cluster glyph-sized components into text rows by vertical centre
    good.sort(key=lambda i: st[i][1] + st[i][3] / 2)
    rows = [[good[0]]]
    for i in good[1:]:
        cy = st[i][1] + st[i][3] / 2; py = np.median([st[j][1] + st[j][3] / 2 for j in rows[-1]])
        (rows[-1].append(i) if abs(cy - py) < 60 else rows.append([i]))
    rows = [r for r in rows if len(r) >= 6]
    if len(rows) < 2: continue
    head = sorted(rows[0], key=lambda i: st[i][0])
    if len(rows[1]) < 15: continue          # the row beneath must be a full text line
    groups = [[head[0]]]
    for i in head[1:]:
        gap = st[i][0] - (st[groups[-1][-1]][0] + st[groups[-1][-1]][2])
        (groups[-1].append(i) if gap < 260 else groups.append([i]))
    if len(groups) < 2: continue
    title = max(groups, key=len)
    if len(title) < 8: continue
    cands = [g for g in (groups[0], groups[-1]) if g is not title and len(g) == len(folio)]
    if len(cands) != 1: continue
    base = float(np.median([st[i][1] + st[i][3] for i in title])) + Y0
    paper = float(np.percentile(region, 90)); ink = float(np.percentile(region, 1))
    used += 1
    for digit, i in zip(folio, cands[0]):
        mx0 = st[i][0] + X0
        ty0 = int(round(base)) - BASE; tx0 = mx0 - LEFT
        if ty0 < 0 or tx0 < 0 or tx0 + W > gray.shape[1]: continue
        tile = gray[ty0:ty0 + H, tx0:tx0 + W].astype(np.float32)
        dens = np.clip((paper - tile) / max(paper - ink, 1), 0, 1)
        m = np.zeros(gray.shape, np.uint8); m[Y0:Y1, X0:X1] = (lab0 == i)
        mask = cv2.dilate(m[ty0:ty0 + H, tx0:tx0 + W], np.ones((7, 7), np.uint8))
        samples[digit].append((dens * mask * 255).astype(np.uint8))
out = sys.argv[2]; os.makedirs(out, exist_ok=True)
for d, lst in samples.items(): np.save(os.path.join(out, f'g_{ord(d):04x}.npy'), np.stack(lst))
print('pages used', used, ' '.join(f'{d}:{len(l)}' for d, l in sorted(samples.items())))
