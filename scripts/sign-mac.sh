#!/bin/zsh -l
# Makes the Mac files signed with a Developer ID and checked by Apple.
#   SIGN_ID="Name (TEAMID)" scripts/sign-mac.sh          builds, signs, sends to Apple, staples
#   SIGN_ID="Name (TEAMID)" scripts/sign-mac.sh --dry    only builds and signs, to try the certificate
# Apple's credentials live in the keychain: xcrun notarytool store-credentials sadnji --team-id TEAMID
set -e; cd "$(dirname "$0")/.."; : ${SIGN_ID:?the name of the certificate}; profile=${NOTARY_PROFILE:-sadnji}; out=release/signed; rm -rf $out
npm run build
common=(--publish never "-c.mac.identity=$SIGN_ID" -c.mac.hardenedRuntime=true -c.directories.output=$out)
if [ "$1" = --dry ]; then npx electron-builder --mac dir --arm64 $common -c.mac.notarize=false; else APPLE_KEYCHAIN_PROFILE=$profile npx electron-builder --mac dmg --arm64 --x64 $common -c.mac.notarize=true; fi
for a in $out/mac*/sadnji.app; do codesign --verify --deep --strict "$a"; codesign -dvv "$a" 2>&1 | grep -E "^(Authority|TeamIdentifier|Timestamp)|flags"; done
[ "$1" = --dry ] && { echo "SIGNED"; exit 0; }
for d in $out/*.dmg; do
  codesign --force --timestamp --sign "Developer ID Application: $SIGN_ID" "$d"
  xcrun notarytool submit "$d" --keychain-profile $profile --wait; xcrun stapler staple "$d"
  spctl -a -vv -t open --context context:primary-signature "$d"
done
for a in $out/mac*/sadnji.app; do xcrun stapler validate "$a"; spctl -a -vv "$a"; done
echo "NOTARIZED"
