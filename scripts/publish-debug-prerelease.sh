#!/usr/bin/env bash
set -euo pipefail
[ "${GITHUB_EVENT_NAME:-}" = push ] && [ "${GITHUB_REF:-}" = refs/heads/main ] || { echo "Publicación solo del push autorizado a main"; exit 1; }
[ "$(git rev-parse HEAD)" = "${RELEASE_SHA:?}" ] || exit 1
[ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$RELEASE_SHA" ] || { echo "main avanzó; no publicar revisión obsoleta"; exit 1; }
TAG=$(jq -r '.tag' android/debug-release.json)
ASSET=$(jq -r '.asset' android/debug-release.json)
VERSION=$(jq -r '.version' android/debug-release.json)
[ "$(jq -r '.packageId' android/debug-release.json)" = dev.osmanjimenez.ritvena ]
[ "$(jq -r '.channel' android/debug-release.json)" = debug ]
[ "$VERSION" = "$(jq -r '.version' package.json)" ]
[[ "$TAG" =~ ^android-debug-[0-9]+\.[0-9]+\.[0-9]+-preview\.[0-9]+$ ]]
[ "$ASSET" = "ritvena-${VERSION}-debug.apk" ]
if gh release view "$TAG" --repo "$GITHUB_REPOSITORY" >/dev/null 2>&1 || git ls-remote --tags origin "refs/tags/$TAG" | grep -q .; then
  echo "La versión ya existe; no se sobrescribe ni se modifica el tag."
  exit 1
fi
FILE=release-artifact/app-debug.apk
HASH=$(sha256sum "$FILE"|awk '{print $1}')
[ "$HASH" = "$(tr -d '[:space:]' < release-artifact/app-debug.apk.sha256)" ]
mkdir -p release-out
cp "$FILE" "release-out/$ASSET"
printf '%s  %s\n' "$HASH" "$ASSET" > release-out/SHA256.txt
python3 - <<'PY'
from pathlib import Path
import struct
files=list(Path("release-evidence").glob("*.png"))
assert len(files)==4,files
for p in files:
 b=p.read_bytes();assert b[:8]==b"\x89PNG\r\n\x1a\n" and len(b)>1000,p
 w,h=struct.unpack(">II",b[16:24]);assert min(w,h)>=320,p
PY
cat > release-out/notes.md <<NOTES
APK **debug temporal de prueba** de Ritvena v$VERSION, compilado desde main $RELEASE_SHA. No es una publicación de Google Play ni una versión release de producción. Instálalo manualmente solo para probar; Android puede exigir desinstalar la app al pasar a una firma distinta. Guarda antes los archivos que necesites. Compatibilidad de codecs/archivos grandes depende de System WebView y hardware. SHA-256: \`$HASH\`.
NOTES
# Draft first; only make public after checking the uploaded binary digest.
gh release create "$TAG" "release-out/$ASSET" release-out/SHA256.txt --repo "$GITHUB_REPOSITORY" --target "$RELEASE_SHA" --title "Ritvena $VERSION · APK debug de prueba" --notes-file release-out/notes.md --draft --prerelease
JSON=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" | jq -s --arg tag "$TAG" 'map(.[])|map(select(.tag_name==$tag))|if length==1 then .[0] else error("release draft not unique") end')
[ "$(jq -r '.draft' <<<"$JSON")" = true ] && [ "$(jq -r '.prerelease' <<<"$JSON")" = true ]
[ "$(jq -r --arg n "$ASSET" '.assets[]|select(.name==$n)|.digest' <<<"$JSON")" = "sha256:$HASH" ]
[ "$(jq -r --arg n "$ASSET" '.assets[]|select(.name==$n)|.size' <<<"$JSON")" = "$(stat -c%s "$FILE")" ]
[ "$(jq -r '.assets[]|select(.name=="SHA256.txt")|.digest' <<<"$JSON")" = "sha256:$(sha256sum release-out/SHA256.txt | awk '{print $1}')" ]
gh release edit "$TAG" --repo "$GITHUB_REPOSITORY" --draft=false --prerelease
