"""Parse IA chOCR into a compact per-page pickle: lines -> words -> chars."""
import re, sys, pickle, html, collections
src, out = sys.argv[1], sys.argv[2]
page_re = re.compile(r'class="ocr_page" id="page_(\d+)"')
line_re = re.compile(r'class="ocr_line"[^>]*title="bbox (\d+) (\d+) (\d+) (\d+); baseline (-?[\d.]+) (-?[\d.]+); x_size ([\d.]+)')
word_re = re.compile(r'class="ocrx_word"[^>]*title="bbox (\d+) (\d+) (\d+) (\d+); x_wconf (\d+)')
char_re = re.compile(r'class="ocrx_cinfo" title="x_bboxes (\d+) (\d+) (\d+) (\d+); x_conf ([\d.]+)">([^<]*)<')
pages = collections.defaultdict(list)
page = None; line = None; word = None
freq = collections.Counter()
for raw in open(src, encoding='utf8'):
    m = page_re.search(raw)
    if m: page = int(m.group(1)); continue
    m = line_re.search(raw)
    if m:
        x0,y0,x1,y1 = map(int, m.group(1,2,3,4))
        line = dict(bbox=(x0,y0,x1,y1), slope=float(m.group(5)), off=float(m.group(6)), xsize=float(m.group(7)), words=[])
        pages[page].append(line); continue
    m = word_re.search(raw)
    if m and line is not None:
        word = dict(bbox=tuple(map(int, m.group(1,2,3,4))), conf=int(m.group(5)), chars=[])
        line['words'].append(word); continue
    m = char_re.search(raw)
    if m and word is not None:
        ch = html.unescape(m.group(6))
        word['chars'].append((ch, tuple(map(int, m.group(1,2,3,4))), float(m.group(5))))
        freq[ch] += 1
pickle.dump(dict(pages), open(out, 'wb'))
print(len(pages), 'pages')
print(''.join(f'{c}:{n} ' for c, n in freq.most_common()))
