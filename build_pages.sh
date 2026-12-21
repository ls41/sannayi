#!/usr/bin/env bash
# 生成 GitHub Pages 静态包到 docs/
set -e
cd "$(dirname "$0")"
rm -rf docs && mkdir -p docs/js
cp web/index.html docs/index.html
cp web/style.css docs/style.css
cp web/app.js docs/app.js
cp web/net.js docs/net.js
cp web/mqtt.min.js docs/mqtt.min.js
cp src/constants.js src/deck.js src/patterns.js src/bidding.js src/engine.js src/bot.js docs/js/
cp docs/规则速查.md docs/规则速查.md 2>/dev/null || true
# 重新生成规则速查到 docs（避免 rm -rf 丢失）
cp RULES.md docs/RULES.md
touch docs/.nojekyll
echo "docs/ 已生成：$(find docs -maxdepth 2 -type f | sort | tr '\n' ' ')"
