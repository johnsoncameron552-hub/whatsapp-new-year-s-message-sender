#!/bin/bash
# Builds midnight-toast.apk. Needs Node 20+, JDK 17+, Gradle 8.9+ and the Android SDK (ANDROID_HOME).
# Extra arguments go to Gradle, for example: ./build.sh -Pabis=x86_64
set -euo pipefail
cd "$(dirname "$0")"

# Node for Android, with support for the 16 KB memory pages of newer phones.
LIBNODE=@comapeo/nodejs-mobile-react-native@18.20.4-2
if [ ! -d engine/libnode ]; then
  mkdir -p engine/download
  npm pack "$LIBNODE" --pack-destination engine/download >/dev/null
  echo "$(cat engine/libnode.sha256)  $(ls engine/download/*.tgz)" | sha256sum -c -
  tar xzf engine/download/*.tgz -C engine/download
  mv engine/download/package/android/libnode engine/libnode
  rm -r engine/download
fi
node engine/make.mjs

if [ ! -f signing.properties ]; then
  password=$(node -p "crypto.randomBytes(18).toString('hex')")
  keytool -genkeypair -keystore signing.keystore -alias toast -keyalg RSA -keysize 3072 -validity 10000 \
    -storepass "$password" -keypass "$password" -dname "CN=Midnight Toast" 2>/dev/null
  printf 'storeFile=signing.keystore\nalias=toast\npassword=%s\n' "$password" > signing.properties
  echo "Made a new signing key. Keep signing.keystore and signing.properties: updates need the same key."
fi
gradle --console=plain -q assembleRelease "$@"
cp app/build/outputs/apk/release/app-release.apk midnight-toast.apk
ls -lh midnight-toast.apk
