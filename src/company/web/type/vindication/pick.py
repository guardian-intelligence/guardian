import pickle, collections, os, sys
pages = pickle.load(open('fontlab/chocr.pkl','rb'))
rare = set('ABCDEFGHJKLMNOPQRSUVWXYZ0123456789()?!:&jzqx—“”\'')
have = {int(f[1:-4]) for f in os.listdir('scans/full')}
need = collections.Counter({c: 60 for c in rare})
percount = {}
for n, lines in pages.items():
    if n in have: continue
    c = collections.Counter()
    for l in lines:
        if not (150 <= l['xsize'] <= 195) or len(l['words']) < 3: continue
        for w in l['words']:
            if w['conf'] < 80: continue
            for ch, box, conf in w['chars']:
                if ch in rare and conf >= 95: c[ch] += 1
    percount[n] = c
chosen = []
for _ in range(int(sys.argv[1])):
    best = max(percount, key=lambda n: sum(min(v, need[ch]) / (1 + 60 - need[ch]) ** 0 * (3 if ch in 'JKQUXYZ0123456789()' else 1) for ch, v in percount[n].items() if need[ch] > 0))
    for ch, v in percount[best].items(): need[ch] = max(0, need[ch] - v)
    chosen.append(best); del percount[best]
print(' '.join(map(str, chosen)))
print({k: v for k, v in need.items() if v > 0}, file=sys.stderr)
