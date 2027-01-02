#!/bin/sh
# Tests what “Tap phones” does without a screen, on this Mac. Needs Xcode.
set -e
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
cp ios/tests/TapCoreTests.swift "$out/main.swift"
xcrun swiftc -swift-version 5 -o "$out/test" ios/App/App/TapCore.swift "$out/main.swift"
"$out/test"
