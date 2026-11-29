# Vindication

The Letters face (`public/fonts/Vindication.woff2`), cut from page scans of
_A Vindication of the Rights of Woman_ (London: J. Johnson, 1792).

Source: Internet Archive item
`bim_eighteenth-century_a-vindication-of-the-rig_wollstonecraft-mary_1792` — an
800 ppi microfilm scan with character-level OCR (`_chocr.html.gz`). The book
is in the public domain; the scans are not checked in.

## Rebuild

Needs Python with `numpy opencv-python-headless fonttools brotli potracer`.

```sh
ID=bim_eighteenth-century_a-vindication-of-the-rig_wollstonecraft-mary_1792
curl -L -o chocr.html.gz "https://archive.org/download/$ID/${ID}_chocr.html.gz" && gunzip chocr.html.gz
python parse_chocr.py chocr.html chocr.pkl        # OCR boxes per page
python pick.py 70                                  # leaves rich in rare letters
# fetch leaves as scans/full/n<leaf>.jpg:
#   https://archive.org/download/$ID/page/n<leaf>_w4806.jpg
python extract.py scans/full s_body                # glyph samples + spacing
python extract_folio.py scans/full s_folio         # digits, from page numbers
MINN=4 OPT=1.0 THIN=2.4 python build.py s_body out          # out/Vindication.{otf,woff2}, contact.png
```

`s_folio` must sit beside `s_body`; `chocr.pkl` beside the scripts.

## How it is made

- **Samples.** Each OCR'd character is cut out by its ink (connected
  components), registered to a baseline fitted through the flat-bottomed
  letters of its own line. Characters whose ink touches a neighbour are
  skipped, except the pairs the printer cast as one sort (fi, fl, ct, ſt, ſh…),
  which are kept as ligatures.
- **Consensus.** Up to 220 impressions of a character are aligned and the
  best-agreeing 60% averaged. The average keeps what every impression shares —
  the cut of the punch and the spread of ink — and drops what only one has.
  The outline is traced from that average.
- **Capitals and small capitals** share OCR labels; they are separated by
  measured height.
- **Digits** are too rare in the text, so they come from the page numbers,
  labelled by leaf position rather than OCR.
- **Spacing.** Side bearings are solved by least squares from the measured
  gaps between neighbours (gap = right bearing + left bearing), then pair
  kerning takes up what bearings cannot. `f` and `ſ` overhang the next letter
  as they do in the book.

`THIN` (scan pixels per side) takes the microfilm's bloom back off: its stems
measure about 0.22 of the x-height where a paper copy's are about 0.15, which
reads as bold on a screen. Strokes are thinned evenly but never below
`MINHALF`, so hairlines survive. `THIN=0` is the weight of the scan.

## Known gaps

- `J` and `Q` (and `& ( ) *`, brackets, double quotes) have no usable samples
  at text size and fall back to the system serif.
- `V X Z` are the lowercase forms scaled up and thinned; `U` and the small
  capitals `B G K L P S U Y` are scaled from their other-case twins. Marked
  provisional in `build.py`.
- There is no italic: the browser slants the roman. The book has one.
- Features: `liga` (fi fl), `dlig` (ct), `smcp`/`c2sc`, `kern`, and `hist`
  (long s and its ligatures), which the site leaves off.
