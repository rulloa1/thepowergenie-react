#!/bin/bash
# Downloads the two Higgsfield garage scenes (Powerwall charging, Powerwall -> EV) and encodes them
# to the homepage flight's specs: 1280x720 desktop (-g 8) and 720p-wide mobile (-g 4), plus posters.
#
# Seams: 03-battery-loop ends on the Powerwall close-up = first frame of 03b-charging;
#        03b-charging's last frame = first frame of 03c-ev; 03c-ev ends on that same close-up,
#        which is where c03-battery-home-v2 starts.
#
# Usage (repo root, needs curl + ffmpeg): bash scripts/fetch-garage-scenes.sh
set -euo pipefail

CDN=https://d8j0ntlcm91z4.cloudfront.net/user_3BYAE0nGoLDUQQTAf44OjBO24sd
VID=public/assets-v2/vid
STILLS=public/assets-v2/stills
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

declare -A SRC=(
  [03b-charging]=hf_20261202_221347_0d099b57-5ced-4ef0-a682-51eddc88afb0.mp4
  [03c-ev]=hf_20261202_221656_db115d3f-9787-4566-a326-707afea54846.mp4
)

for name in 03b-charging 03c-ev; do
  echo "== $name"
  curl -fsSL -o "$TMP/$name.mp4" "$CDN/${SRC[$name]}"
  ffmpeg -v error -y -i "$TMP/$name.mp4" -vf "scale=1280:720:flags=lanczos" \
    -an -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
    -g 8 -keyint_min 8 -sc_threshold 0 -movflags +faststart "$VID/encoded/$name.mp4"
  ffmpeg -v error -y -i "$VID/encoded/$name.mp4" -vf "scale=720:-2" \
    -an -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p \
    -g 4 -keyint_min 4 -sc_threshold 0 -movflags +faststart "$VID/mobile/$name.mp4"
  ffmpeg -v error -y -i "$VID/encoded/$name.mp4" -frames:v 1 -c:v libwebp -quality 82 "$STILLS/$name.webp"
  ffmpeg -v error -y -i "$VID/mobile/$name.mp4" -frames:v 1 -c:v libwebp -quality 80 "$STILLS/$name-m.webp"
done
echo "done"
