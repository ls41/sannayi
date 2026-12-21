#!/usr/bin/env bash
# 生成 GitHub Pages 静态包到 docs/
set -e
cd "$(dirname "$0")"
mkdir -p docs/js
cp web/index.html docs/index.html
cp web/style.css docs/style.css
cp web/app.js docs/app.js
cp src/constants.js src/deck.js src/patterns.js src/bidding.js src/engine.js src/bot.js docs/js/
touch docs/.nojekyll
echo "docs/ 已生成：$(find docs -maxdepth 2 -type f | sort | tr '\n' ' ')"
