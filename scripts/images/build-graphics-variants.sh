#!/usr/bin/env bash
# Regenerate the responsive WebP variants used by the graphics gallery.
#
# The registered artwork in public/graphics/ is the ORIGINAL export (multi-megabyte
# PNG/JPEG). Serving those directly made the gallery the heaviest part of the
# portfolio page, so each design gets fixed-width WebP variants here and the
# gallery requests only the size it needs (see lib/graphics-gallery.ts).
#
# Idempotent: existing variants are left alone. Delete public/graphics/opt/ first
# for a clean rebuild. Requires ImageMagick built with the WEBP delegate.
#
#   bash scripts/images/build-graphics-variants.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

WIDTHS="${WIDTHS:-320 640 960 1440}"
QUALITY="${QUALITY:-78}"
mkdir -p public/graphics/opt

generated=0
skipped=0
for f in public/graphics/*.png public/graphics/*.jpg; do
  [ -e "$f" ] || continue
  base=$(basename "$f")
  name="${base%.*}"
  orig_w=$(identify -format '%w' "$f[0]" 2>/dev/null) || { echo "skip (unreadable): $base" >&2; continue; }
  for w in $WIDTHS; do
    # Never upscale past the source width.
    if [ "$w" -gt "$orig_w" ]; then w=$orig_w; fi
    out="public/graphics/opt/${name}-${w}.webp"
    if [ -e "$out" ]; then skipped=$((skipped + 1)); continue; fi
    convert "$f[0]" -auto-orient -resize "${w}x>" -strip -quality "$QUALITY" \
      -define webp:method=6 "$out"
    generated=$((generated + 1))
  done
done

echo "graphics variants: ${generated} generated, ${skipped} already present"
du -sh public/graphics/opt
