#!/bin/bash
# Re:Orna ポータル（社内専用）の起動・更新ランチャー（Mac）
# ダブルクリックで：最新版を取得 → ~/reorna-portal に配置（.env と data は残す）→ 起動 → ブラウザで開く
# 止めるときは、この画面で Ctrl + C
#
#   bash "Re:Orna ポータル.command" --env   … 設定ファイル（.env）をテキストエディットで開く
#
# posting_sys（~/posting-sys）とは別の場所・別のポート（4100）で動く。

REPO="kazunaaaaa/posting_sys"
BRANCH="${PORTAL_BRANCH:-claude/sharp-mendel-le5l5q}"
APP_DIR="${PORTAL_DIR:-$HOME/reorna-portal}"
SELF="$0"

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
die()  { printf '  \033[31m✗ %s\033[0m\n' "$1"; read -r -p "  Enterで閉じる" _; exit 1; }

# 実行中にこのファイル自体が更新されても壊れないよう、全体を関数にしてから実行する
main() {
printf '\033[1m\n=== Re:Orna ポータル ===\033[0m\n  置き場所: %s\n\n' "$APP_DIR"

# Git の作業フォルダの中から実行したときは、その場で起動する（開発用）
HERE="$(cd "$(dirname "$SELF")" && pwd)"
if [ -f "$HERE/server.mjs" ] && [ -d "$HERE/../.git" ]; then APP_DIR="$HERE"; DEV=1; fi

command -v node >/dev/null 2>&1 || { open "https://nodejs.org/ja"; die "Node.js が見つかりません。開いたページから「LTS」版を入れて、もう一度ダブルクリックしてください"; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || die "Node.js が古いです（18以上が必要）。https://nodejs.org/ja から入れ直してください"

open_env() {
  [ -f "$APP_DIR/.env" ] || cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  open -e "$APP_DIR/.env"
}

update_code() {
  local tmp src bak keep
  tmp="$(mktemp -d)"
  if curl -fsSL --retry 2 "https://codeload.github.com/$REPO/zip/refs/heads/$BRANCH" -o "$tmp/src.zip" && unzip -q "$tmp/src.zip" -d "$tmp/x"; then
    src="$(find "$tmp/x" -mindepth 2 -maxdepth 2 -type d -name portal | head -1)"
    [ -n "$src" ] || { rm -rf "$tmp"; warn "ダウンロードした中にポータルが見つかりません。今のまま起動します"; return; }
    if [ -d "$APP_DIR" ]; then
      bak="$APP_DIR.updating-$$"
      mv "$APP_DIR" "$bak" || { rm -rf "$tmp"; die "フォルダを入れ替えられません（$APP_DIR を開いているアプリを閉じてください）"; }
      mv "$src" "$APP_DIR"
      for keep in .env data; do
        if [ -e "$bak/$keep" ]; then rm -rf "${APP_DIR:?}/$keep"; mv "$bak/$keep" "$APP_DIR/$keep"; fi
      done
      rm -rf "$bak"
    else
      mv "$src" "$APP_DIR"
    fi
    chmod +x "$APP_DIR/start-portal-mac.command"
    ok "最新版に更新しました"
    # デスクトップのランチャー自身も最新に
    if [ -f "$SELF" ] && ! cmp -s "$APP_DIR/start-portal-mac.command" "$SELF"; then
      cp "$APP_DIR/start-portal-mac.command" "$SELF.new" 2>/dev/null && chmod +x "$SELF.new" && mv -f "$SELF.new" "$SELF" && ok "ランチャーも更新しました（次回から反映）"
    fi
  else
    [ -d "$APP_DIR" ] && warn "ダウンロードできませんでした（オフライン？）。今のまま起動します" || { rm -rf "$tmp"; die "ダウンロードできませんでした。インターネット接続を確認してください"; }
  fi
  rm -rf "$tmp"
}

# 同時に2つ起動されると、更新中のフォルダからサーバーが動いて壊れるため、1つだけにする
LOCK="${TMPDIR:-/tmp}/reorna-portal.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +2 2>/dev/null)" ]; then rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null; else die "別の画面でポータルを起動中です。そちらが終わってから、もう一度ダブルクリックしてください"; fi
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

PORT=$(grep -E '^PORTAL_PORT=' "$APP_DIR/.env" 2>/dev/null | cut -d= -f2); PORT=${PORT:-4100}

# 動いている古いポータルがあれば止める（ダブルクリック＝再起動）
if [ "$1" != "--env" ] && command -v lsof >/dev/null 2>&1; then
  for pid in $(lsof -ti "tcp:$PORT" -sTCP:LISTEN 2>/dev/null); do
    if ps -o command= -p "$pid" 2>/dev/null | grep -q "server.mjs"; then kill "$pid" 2>/dev/null && ok "動いていたポータルを止めました（再起動します）"; fi
  done
  for i in 1 2 3 4 5; do lsof -ti "tcp:$PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 1; done
fi

# 前回の更新が途中で止まっていたら片付ける（設定・データは本体へ戻す）
for old in "$APP_DIR".updating-*; do
  [ -d "$old" ] || continue
  for keep in .env data; do
    if [ -e "$old/$keep" ] && [ ! -e "$APP_DIR/$keep" ] && [ -d "$APP_DIR" ]; then mv "$old/$keep" "$APP_DIR/$keep"; fi
  done
  [ -e "$old/.env" ] || rm -rf "$old"
done

[ -z "$DEV" ] && update_code
cd "$APP_DIR" || die "$APP_DIR に移動できません"

if [ "$1" = "--env" ]; then open_env; ok "設定ファイルを開きました。保存したら、もう一度ダブルクリックで起動してください"; exit 0; fi

FIRST=""
if [ ! -f .env ]; then
  open_env; FIRST=1
  printf '\n  \033[1m初回設定:\033[0m テキストエディットで開いた .env に Notion のトークンとURLを貼って ⌘S で保存してください。\n'
  printf '  保存したら、この画面で Ctrl + C → デスクトップの「Re:Orna ポータル」をもう一度ダブルクリックすると反映されます。\n\n'
fi

if curl -fs "http://localhost:$PORT/api/health" >/dev/null 2>&1; then
  die "4100番を別のプログラムが使っています。.env の PORTAL_PORT を別の番号（例: 4110）にしてください"
fi
[ -z "$FIRST" ] && ( for i in $(seq 1 30); do sleep 1; curl -fs "http://localhost:$PORT/api/health" >/dev/null 2>&1 && { open "http://localhost:$PORT"; break; }; done ) &
printf '  🌐 http://localhost:%s  （止めるときは Ctrl + C）\n\n' "$PORT"
rmdir "$LOCK" 2>/dev/null; trap - EXIT
exec node "$APP_DIR/server.mjs"
}

main "$@"
exit $?
