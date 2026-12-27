#!/bin/bash
# Wandelt die Cisco-Netzwerksymbole (EPS) für scripts/build-symbols.js in SVG um. Nur zum Bauen, braucht Ghostscript und Poppler.
#   scripts/convert-cisco.sh <Ordner mit den EPS-Dateien aus 3015_eps.zip> <Zielordner>
# Quelle: https://www.cisco.com/c/en/us/about/brand-center/network-topology-icons.html (Icons for printed collateral, PMS 3015, EPS)
# Die Zeichnung bleibt unverändert. Nur leerer Rand um das Symbol fällt weg.
set -u
[ $# -eq 2 ] || { echo "Aufruf: $0 <EPS-Ordner> <Zielordner>"; exit 1; }
mkdir -p "$2"
one() {
  local name pdf box
  name=$(basename "$1" | sed -E 's/\.[Ee][Pp][Ss]$//' | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-|-$//g')
  pdf=$(mktemp --suffix=.pdf)
  if timeout 60 gs -q -dSAFER -dBATCH -dNOPAUSE -dEPSCrop -sDEVICE=pdfwrite -o "$pdf" "$1" >/dev/null 2>&1 && pdftocairo -svg "$pdf" "$2/$name.svg"; then
    # Kasten der Zeichnung in PDF-Punkten, Ursprung unten links
    box=$(timeout 60 gs -q -dSAFER -dBATCH -dNOPAUSE -sDEVICE=bbox "$pdf" 2>&1 | sed -n 's/^%%HiResBoundingBox: //p')
    awk -v box="$box" '
      !done && match($0, /viewBox="[^"]*"/) {
        split(substr($0, RSTART + 9, RLENGTH - 10), v, " "); split(box, b, " ")
        if (b[3] > b[1] && b[4] > b[2]) $0 = substr($0, 1, RSTART - 1) sprintf("viewBox=\"%.3f %.3f %.3f %.3f\"", b[1] - 0.2, v[4] - b[4] - 0.2, b[3] - b[1] + 0.4, b[4] - b[2] + 0.4) substr($0, RSTART + RLENGTH)
        done = 1
      }
      { print }' "$2/$name.svg" > "$pdf.svg" && mv "$pdf.svg" "$2/$name.svg"
  else
    echo "nicht lesbar: $1"
  fi
  rm -f "$pdf"
}
export -f one
find "$1" -maxdepth 1 -iname '*.eps' -print0 | xargs -0 -P 4 -I{} bash -c 'one "$1" "$2"' _ {} "$2"
