<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# Fonts for the README images

`tools/render-readme-images.mjs` runs Chromium with a fontconfig file that sees only the fonts in this folder, so a picture
comes out the same on every machine: the machine's own fonts never reach it. The print CSS asks for `system-ui`; the renderer's
fontconfig file maps it, and the other names in the font stacks, to Inter.

| File | Font | Licence | Made from |
|---|---|---|---|
| `Inter-Regular.otf`, `Inter-Bold.otf` | Inter 4.0 | SIL Open Font License 1.1, © 2016 The Inter Project Authors | The `fonts-inter` package (the upstream release files), cut down to the characters the forms print (U+0020-007E, U+00A0-00FF without U+00AD, and the dashes, quotes, arrows and U+20B9 below) |
| `NotoSansSymbols2-Regular.ttf` | Noto Sans Symbols 2 | SIL Open Font License 1.1, © 2022 The Noto Project Authors | `@expo-google-fonts/noto-sans-symbols-2` 0.4.1, cut down to U+2610 to U+2612 and U+2713 (the tick boxes Inter does not draw) |

The files are subsets, made with fontTools' `pyftsubset` (4.69.1):

```
pyftsubset Inter-Regular.otf --unicodes="U+0020-007E,U+00A0-00FF,U+2010-2027,U+2030-203A,U+20B9,U+2190-2193,U+2713" --layout-features='*' --no-hinting --output-file=Inter-Regular.otf
pyftsubset NotoSansSymbols2_400Regular.ttf --unicodes="U+2610-2612,U+2713" --layout-features='' --no-hinting --output-file=NotoSansSymbols2-Regular.ttf
```

(Inter-Bold is made the same way from `Inter-Bold.otf`.) Neither licence reserves a font name, so the subsets keep their names. The
licence text is in `LICENSES/OFL-1.1.txt`. A character a form prints that these files lack would fall back to nothing:
`tools/render-readme-images.mjs` draws a page only after checking that it carries the draft line, and the pictures are compared
with a fresh render in CI, so a missing glyph shows as a failing check.
