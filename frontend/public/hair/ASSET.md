# Studio macro hair texture assets

All four texture maps (`1600 × 800`, 2:1 landscape WebP Q92) are neutral achromatic
monochrome greyscale (`mean ≈ 127.2–127.8`, uniform flat-fielded lighting,
edge-to-edge dense hair with zero backdrop borders, scalp, or flash posterization).
They were generated locally via `image-generator` (native `1344 × 756` 16:9, cropped
to clean edge-free 2:1 and Lanczos3-upsampled to `1600 × 800` with subtle micro-sharpening)
for linear-light WebGL2 Marschner/Chiang shading, multi-scale ambient occlusion, and
flow-aligned per-bundle variation:

- Straight detail (`macro-straight.webp`, `1600 × 800`, `498.3 KB`, `mean 127.3`): Type 1A–1B straight silky strands with fine flyaways and natural depth-of-field.
- Wavy detail (`macro-wave.webp`, `1600 × 800`, `517.6 KB`, `mean 127.2`): Type 2B vertical top-to-bottom soft S-wave clumped locks (rotated 90° from the wide capture and DP-seam stitched side-by-side to 2:1 with zero ghosting).
- Curly detail (`macro-tight.webp`, `1600 × 800`, `569.8 KB`, `mean 127.8`): Type 3A–3B spiral ringlets with soft gamma/toe lift so deep recesses stay velvety for blonde shading.
- Coily Type 4C detail (`macro-coily.webp`, `1600 × 800`, `699.9 KB`, `mean 127.2`): Tightly coiled Type 4C helical Z-pattern strands with corner-to-corner uniform exposure.

## Drop-in DSLR upgrade path
These synthetic textures are clean stand-ins until real studio macro photographs are
captured or licensed. Any real neutral greyscale `2048 × 1024+` (2:1) DSLR macro shot
captured under flat, diffused CRI 95+ `5500–6500K` softbox lighting (mean luminance ~127,
edge-to-edge hair, no vignette) can directly replace these four `.webp` files with zero
code changes.
