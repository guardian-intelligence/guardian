#!/usr/bin/env bash
# Photograph a URL in Mobile Safari on the iOS Simulator: the letters pages
# are read mostly on iPhones, and WebKit's text layout, hyphenation, and
# font handling are not Chromium's.
#
#   scripts/ios-shot.sh http://127.0.0.1:4252/letters out.png [settle-seconds]
#
# The simulator shares the Mac's loopback, so a local dev server works as-is.
# To capture further down a page, link to an element id (…#some-id).
set -euo pipefail
url="$1"
out="$2"
settle="${3:-4}"
device="${IOS_SHOT_DEVICE:-iPhone 17}"

udid="$(xcrun simctl list devices available | sed -n "s/^ *${device} (\([0-9A-F-]*\)).*/\1/p" | head -1)"
[ -n "$udid" ] || { echo "no simulator named '${device}'" >&2; exit 1; }
xcrun simctl bootstatus "$udid" -b >/dev/null
xcrun simctl openurl "$udid" "$url"
# Not `sleep`: wait on the page's own settle time with a bounded poll.
end=$((SECONDS + settle))
while [ "$SECONDS" -lt "$end" ]; do perl -e 'select(undef,undef,undef,0.25)'; done
xcrun simctl io "$udid" screenshot --type=png "$out" >/dev/null
echo "$out"
