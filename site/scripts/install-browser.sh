#!/usr/bin/env bash
# Installs a Playwright browser and Ubuntu's packages for it, for CI. A browser already in the cache isn't downloaded.
#
#   scripts/install-browser.sh chromium|webkit        run from site/
#
# Some downloads from Ubuntu's mirror crawl: the same 22 MB that takes 2 seconds took over 5 minutes at 70 KB/s, and
# once 52 minutes for WebKit. A new connection is usually fast again, so a try that isn't done in time is stopped and
# the next one carries on from the packages already downloaded. The last try has no limit.
set -euo pipefail
engine=$1
cli=node_modules/playwright/cli.js
[ -f "$cli" ] || { echo "Playwright isn't installed here: run npm ci in site/ first" >&2; exit 1; }
for limit in ${INSTALL_LIMITS:-60 90 0}; do   # seconds; 0 is no limit
  if sudo env "PATH=$PATH" timeout "$limit" node "$cli" install-deps "$engine"; then
    exec node "$cli" install "$engine"
  fi
  echo "== the packages weren't installed (limit $limit s); trying again"
  sudo dpkg --configure -a   # in case the stop came while a package was being set up
done
echo "Ubuntu's packages for $engine could not be installed" >&2
exit 1
