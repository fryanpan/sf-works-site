#!/usr/bin/env bash
# Installs a Playwright browser and Ubuntu's packages for it, for CI. A browser already in the cache isn't downloaded.
#
#   scripts/install-browser.sh chromium|webkit        run from site/
#
# Some downloads from Ubuntu's mirror crawl: the same 22 MB that takes 2 seconds took over 5 minutes at 70 KB/s, and
# once 52 minutes for WebKit. A new connection is usually fast again, so the packages are downloaded first, and a
# download that isn't done in time is stopped and carried on by the next try. Only downloads are ever stopped: the
# install comes after, with no limit, and fetches whatever is still missing.
set -euo pipefail
engine=$1
cli=node_modules/playwright/cli.js
download=$(mktemp)
echo 'APT::Get::Download-Only "true";' > "$download"
chmod 644 "$download"
for limit in ${DOWNLOAD_LIMITS:-60 90}; do   # seconds
  sudo env "PATH=$PATH" "APT_CONFIG=$download" timeout "$limit" node "$cli" install-deps "$engine" && break
  echo "== the packages weren't all downloaded in $limit s; trying again"
  sleep 2   # for the stopped download to let go of apt's lock
done
exec node "$cli" install --with-deps "$engine"
