#!/bin/bash
# Re:Orna ポータルをダブルクリックで起動（Mac）。止めるときはこの画面で Ctrl + C
cd "$(dirname "$0")" || exit 1
PORT=$(grep -E '^PORTAL_PORT=' .env 2>/dev/null | cut -d= -f2); PORT=${PORT:-4100}
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js が見つかりません。posting_sys と同じく https://nodejs.org/ から入れてください。"; read -r -p "Enterで閉じる"; exit 1
fi
if curl -fs "http://localhost:$PORT/api/health" >/dev/null 2>&1; then
  open "http://localhost:$PORT"; exit 0
fi
( for i in $(seq 1 30); do sleep 1; curl -fs "http://localhost:$PORT/api/health" >/dev/null 2>&1 && { open "http://localhost:$PORT"; break; }; done ) &
echo "Re:Orna ポータルを起動します → http://localhost:$PORT （止めるときは Ctrl + C）"
node server.mjs
