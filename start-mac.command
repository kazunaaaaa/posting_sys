#!/bin/bash
# ============================================================
#  ポスティング配布エリア選択システム  起動・更新ランチャー（Mac）
#
#  ダブルクリック（引数なし）:
#    最新コードを取得 → 部品をインストール → 町丁目データを事前取得 → 起動してブラウザで開く
#    ※ 自動起動を登録済みなら、更新後にバックグラウンドのアプリを再起動してブラウザを開く
#
#  ターミナルから:
#    bash ポスティング起動.command --install-autostart   Macログイン時の自動起動を登録（--no-browser で起動時にブラウザを開かない）
#    bash ポスティング起動.command --uninstall-autostart 自動起動を解除
#    bash ポスティング起動.command --status              自動起動・アプリの状態を表示
#    bash ポスティング起動.command --repair              動かなくなったときの修復（部品の入れ直し・自動起動の再登録・診断ファイル作成）
#
#  設定（環境変数で上書き可）:
#    APP_DIR        アプリの置き場所（既定: ~/posting-sys）
#    PREFETCH_AREA  事前取得する範囲（既定: 一都三県。全国 / なし など）
#    PORT           アプリのポート（既定: 4000）
# ============================================================

# 実行中にこのファイル自体が更新されても安全なよう、全体を関数にしてから実行する
main() {
  APP_DIR="${APP_DIR:-$HOME/posting-sys}"
  REPO="kazunaaaaa/posting_sys"
  BRANCH="${BRANCH:-claude/posting-area-distribution-s7c07d}"
  PREFETCH_AREA="${PREFETCH_AREA:-一都三県}"
  PORT="${PORT:-4000}"
  LABEL="com.posting-sys.app"
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  LOG_DIR="$HOME/Library/Logs"
  SELF="$0"
  MODE="${1:-run}"

  case "$MODE" in
    --service)             service_mode ;;
    --install-autostart)   shift; install_autostart "$@" ;;
    --uninstall-autostart) uninstall_autostart ;;
    --status)              show_status ;;
    --repair)              repair_mode ;;
    *)                     interactive_mode ;;
  esac
}

# ---------- 表示 ----------
say()  { printf '\n\033[1;35m▶ %s\033[0m\n' "$1"; }
ok()   { printf '  \033[32m✓ %s\033[0m\n' "$1"; }
warn() { printf '  \033[33m! %s\033[0m\n' "$1"; }
die()  { printf '\n\033[31m✗ %s\033[0m\n' "$1"; write_diagnostics "$1"; pause; exit 1; }
pause() { if [ -t 0 ]; then read -r -p "  Enter キーで閉じます…" _; fi; }
open_url() { if command -v open >/dev/null 2>&1; then open "$1"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$1" >/dev/null 2>&1; fi; }
healthy() { curl -fs "http://localhost:$PORT/api/health" >/dev/null 2>&1; }
banner() { printf '\033[1m\n=== 📮 ポスティング配布エリア選択システム ===\033[0m\n  置き場所: %s\n' "$APP_DIR"; }
autostart_installed() { [ -f "$PLIST" ]; }

# ---------- 共通ステップ ----------
check_node() {
  say "Node.js を確認"
  # macOSやHomebrewの更新でPATHから外れることがあるので、よくある場所も探す
  if ! command -v node >/dev/null 2>&1; then
    local d
    for d in /usr/local/bin /opt/homebrew/bin "$HOME/.volta/bin" "$HOME/.local/bin" $(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -V | tail -1); do
      if [ -x "$d/node" ]; then export PATH="$d:$PATH"; ok "Node.js を $d で見つけました"; break; fi
    done
  fi
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    warn "Node.js が見つかりません。開いたページから「LTS」版をインストールして、もう一度実行してください。"
    open_url "https://nodejs.org/ja"
    die "Node.js が未インストールです"
  fi
  # 入っていても、OSの更新で動かなくなっている場合がある（ライブラリが見つからない等）
  local v
  if ! v="$(node -v 2>&1)"; then
    printf '%s\n' "$v" | head -5
    warn "Node.js が壊れています（macOSの更新後によく起こります）。開いたページから「LTS」版を入れ直してください。"
    open_url "https://nodejs.org/ja"
    die "Node.js が動きません: $(printf '%s' "$v" | head -1)"
  fi
  local major="${v#v}"; major="${major%%.*}"
  if [ "${major:-0}" -lt 18 ] 2>/dev/null; then
    open_url "https://nodejs.org/ja"
    die "Node.js $v は古すぎます。開いたページから「LTS」版をインストールしてください"
  fi
  ok "Node.js $v（$(command -v node)）"
}

# 最新コードを取得して入れ替える（.env・部品・旧データは引き継ぐ）
update_code() {
  say "最新のコードを取得"
  local tmp src bak keep
  tmp="$(mktemp -d)"
  if curl -fsSL --retry 2 "https://codeload.github.com/$REPO/zip/refs/heads/$BRANCH" -o "$tmp/src.zip" \
     && unzip -q "$tmp/src.zip" -d "$tmp/x"; then
    src="$(find "$tmp/x" -mindepth 1 -maxdepth 1 -type d | head -1)"
    if [ -d "$APP_DIR" ]; then
      bak="$APP_DIR.updating-$$"
      mv "$APP_DIR" "$bak" || { rm -rf "$tmp"; die "フォルダを入れ替えられません（$APP_DIR を開いているアプリを閉じてください）"; }
      mv "$src" "$APP_DIR"
      for keep in .env node_modules server/node_modules client/node_modules server/data/towns server/data/boundaries; do
        if [ -e "$bak/$keep" ]; then rm -rf "${APP_DIR:?}/$keep"; mkdir -p "$(dirname "$APP_DIR/$keep")"; mv "$bak/$keep" "$APP_DIR/$keep"; fi
      done
      rm -rf "$bak"
    else
      mkdir -p "$(dirname "$APP_DIR")"
      mv "$src" "$APP_DIR"
    fi
    date +%s > "$APP_DIR/.last-update"
    ok "最新版に更新しました"
  else
    if [ -d "$APP_DIR" ]; then warn "ダウンロードできませんでした（オフライン？）。今のコードのまま起動します"
    else rm -rf "$tmp"; die "コードをダウンロードできませんでした。インターネット接続を確認してください"; fi
  fi
  rm -rf "$tmp"
  cd "$APP_DIR" || die "$APP_DIR に移動できません"
}

# このランチャー自身も最新版に（プロジェクト外に置いている場合。開発用のGit作業フォルダ内では行わない）
self_update() {
  [ -d "$(dirname "$SELF")/.git" ] && return 0
  case "$SELF" in
    "$APP_DIR"/*) ;;
    *) if [ -f "$APP_DIR/start-mac.command" ] && [ -f "$SELF" ] && ! cmp -s "$APP_DIR/start-mac.command" "$SELF"; then
         cp "$APP_DIR/start-mac.command" "$SELF" 2>/dev/null && chmod +x "$SELF" && ok "ランチャーも更新しました（次回から反映）"
       fi ;;
  esac
}

# デスクトップの「ポスティング起動」が無くなっていたら作り直す
ensure_shortcut() {
  local dest="$HOME/Desktop/ポスティング起動.command"
  [ -d "$HOME/Desktop" ] || return 0
  [ -e "$dest" ] && return 0
  [ -f "$APP_DIR/start-mac.command" ] || return 0
  cp "$APP_DIR/start-mac.command" "$dest" 2>/dev/null && chmod +x "$dest" && ok "デスクトップに「ポスティング起動」を作り直しました"
}

ensure_env() {
  say "APIキーの設定を確認"
  local f
  if [ ! -f .env ]; then
    # 以前の置き場所（デスクトップ）から引き継ぐ
    for f in "$HOME/Desktop/posting_sys/.env" "$HOME/Desktop/posting_sys_old/.env"; do
      if [ -f "$f" ]; then cp "$f" .env && ok "$(dirname "$f" | sed "s|$HOME|~|") から .env を引き継ぎました"; break; fi
    done
  fi
  if [ ! -f .env ]; then
    if [ -t 0 ]; then
      echo "  初回設定です。キーを貼り付けて Enter（分からなければ空のまま Enter）"
      read -r -p "  Google Maps APIキー: " GKEY
      read -r -p "  e-Stat アプリケーションID: " EKEY
      { echo "GOOGLE_MAPS_API_KEY=$GKEY"; echo "ESTAT_APP_ID=$EKEY"; } > .env
      ok ".env を作成しました"
    else
      warn ".env がありません（キー未設定のまま起動します）"
    fi
  else
    ok ".env あり"
  fi
}

install_deps() {
  say "部品をインストール（初回は数分）"
  cd "$APP_DIR" || die "$APP_DIR に移動できません"
  if npm run install:all --silent >"$APP_DIR/.install.log" 2>&1; then ok "インストール完了"; return 0; fi
  # OSやNode.jsの更新後は、古い部品が合わなくなることがある → 消して入れ直す
  warn "インストールに失敗したため、部品を消して入れ直します"
  clean_deps
  if npm run install:all --silent >"$APP_DIR/.install.log" 2>&1; then ok "インストール完了（入れ直し）"
  else tail -20 "$APP_DIR/.install.log"; die "インストールに失敗しました（上のメッセージを確認）"; fi
}

clean_deps() {
  rm -rf "$APP_DIR/node_modules" "$APP_DIR/server/node_modules" "$APP_DIR/client/node_modules"
  npm cache verify >/dev/null 2>&1 || true
}

prefetch_fg() {
  { [ "$PREFETCH_AREA" = "なし" ] || [ -z "$PREFETCH_AREA" ]; } && return 0
  say "町丁目データを事前取得（$PREFETCH_AREA・取得済みはスキップ）"
  local awake=""; command -v caffeinate >/dev/null 2>&1 && awake="caffeinate -i"
  if $awake npm --prefix server run --silent towns:prefetch -- "$PREFETCH_AREA"; then ok "事前取得 完了"
  else warn "一部の市区町村を取得できませんでした（次回の起動時に自動で再取得します）"; fi
}

build_client() {
  if npm --prefix "$APP_DIR/client" run --silent build >"$APP_DIR/.build.log" 2>&1 && [ -f "$APP_DIR/client/dist/index.html" ]; then ok "画面を準備しました"; return 0; fi
  # 画面の部品（esbuild 等）がOS・CPUの種類と合わなくなった場合 → 入れ直して再試行
  warn "画面の準備に失敗したため、画面の部品を入れ直します"
  rm -rf "$APP_DIR/client/node_modules"
  if npm --prefix "$APP_DIR/client" install --silent >>"$APP_DIR/.build.log" 2>&1 && npm --prefix "$APP_DIR/client" run --silent build >>"$APP_DIR/.build.log" 2>&1 && [ -f "$APP_DIR/client/dist/index.html" ]; then
    ok "画面を準備しました（入れ直し）"
  else
    tail -20 "$APP_DIR/.build.log"; die "画面のビルドに失敗しました"
  fi
}

# ポート（既定4000）が別のアプリに使われていたら空いている番号に切り替える
pick_port() {
  healthy && return 0
  lsof -ti "tcp:$PORT" >/dev/null 2>&1 || return 0
  local p
  for p in 4100 4200 4300 4400 4500; do
    if ! lsof -ti "tcp:$p" >/dev/null 2>&1; then warn "ポート $PORT は別のアプリが使用中のため、$p を使います"; PORT="$p"; return 0; fi
  done
  die "ポート $PORT は別のアプリが使用中です（そのアプリを閉じてください）"
}

# 診断ファイル（APIキーなどの値は含めない）
write_diagnostics() {
  [ -n "$DIAG_WRITTEN" ] && return 0
  DIAG_WRITTEN=1
  local f="$HOME/Desktop/ポスティング診断.txt"
  [ -d "$HOME/Desktop" ] || f="$HOME/ポスティング診断.txt"
  {
    echo "=== ポスティング 診断 $(date '+%Y-%m-%d %H:%M:%S') ==="
    echo "エラー: ${1:-なし}"
    echo "macOS: $(sw_vers -productVersion 2>/dev/null) ($(sw_vers -buildVersion 2>/dev/null)) / CPU: $(uname -m)"
    echo "node: $(command -v node 2>/dev/null) $(node -v 2>&1 | head -1)"
    echo "npm: $(npm -v 2>&1 | head -1)"
    echo "アプリ: $APP_DIR $( [ -d "$APP_DIR" ] && echo あり || echo なし ) / 部品: $( [ -d "$APP_DIR/server/node_modules" ] && echo あり || echo なし ) / 画面: $( [ -f "$APP_DIR/client/dist/index.html" ] && echo あり || echo なし )"
    if [ -f "$APP_DIR/.env" ]; then
      echo ".env: あり（設定済みのキー: $(grep -E '^[A-Z_]+=.+' "$APP_DIR/.env" | cut -d= -f1 | tr '\n' ' ')）"
    else echo ".env: なし"; fi
    echo "ポート $PORT: $(lsof -ti "tcp:$PORT" 2>/dev/null | head -1 | xargs -I{} ps -o comm= -p {} 2>/dev/null || echo 空き)"
    echo "自動起動: $( [ -f "$PLIST" ] && echo 登録済み || echo 未登録 )"
    launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -E 'state =|last exit code|pid =' | sed 's/^/  /'
    for log in "$APP_DIR/.install.log" "$APP_DIR/.build.log" "$LOG_DIR/posting-sys.log"; do
      [ -f "$log" ] || continue
      echo; echo "--- $(basename "$log")（最後の40行）---"; tail -40 "$log"
    done
  } 2>&1 | sed -E 's/(appId=|key=|KEY=|_ID=)[^&" ]+/\1****/g; s/AIza[0-9A-Za-z_-]{20,}/AIza****/g; s/sk-ant-[0-9A-Za-z_-]+/sk-ant-****/g' > "$f"
  printf '\n  \033[1m診断ファイルを作りました: %s\033[0m\n  このファイルを開発者に送ってください（APIキーは伏せてあります）\n' "$f"
}

wait_and_open() {
  local i
  for i in $(seq 1 120); do sleep 1; healthy && { open_url "http://localhost:$PORT"; return 0; }; done
  return 1
}

# ---------- 通常起動（ダブルクリック）----------
interactive_mode() {
  banner
  check_node
  update_code
  self_update
  ensure_shortcut
  ensure_env
  install_deps
  prefetch_fg

  say "アプリを起動"
  build_client
  if autostart_installed && command -v launchctl >/dev/null 2>&1; then
    # 自動起動（バックグラウンド）を使っている場合は、それを再起動して新しいコードを反映
    launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || launchctl start "$LABEL" 2>/dev/null
    if wait_and_open; then ok "バックグラウンドのアプリを再起動して開きました（このウィンドウは閉じてOK）"; pause; return 0; fi
    # macOSの更新後などで自動起動が動かない → 登録し直して再挑戦
    warn "バックグラウンドのアプリが応答しないため、自動起動を登録し直します"
    if register_autostart "$(autostart_open_browser)" && wait_and_open; then ok "自動起動を登録し直して開きました（このウィンドウは閉じてOK）"; pause; return 0; fi
    # それでもだめなら、このウィンドウで起動する（エラーがあれば画面に出る）
    warn "自動起動が動かないため、このウィンドウで起動します（システム設定 → 一般 → ログイン項目 で bash／ポスティングが許可されているか確認してください）"
    write_diagnostics "自動起動が応答しません"
    launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1
    sleep 1
  fi
  # すでにこのアプリが動いていれば止めてから起動し直す
  if healthy; then
    lsof -ti "tcp:$PORT" 2>/dev/null | xargs kill 2>/dev/null; sleep 1
    ok "起動中だった古いアプリを停止しました"
  fi
  pick_port
  ( wait_and_open ) &
  printf '\n  \033[1m🌐 http://localhost:%s をブラウザで開きます。止めるときは Ctrl + C\033[0m\n\n' "$PORT"
  PORT="$PORT" npm --prefix server start || die "アプリが止まりました（上のエラーを確認してください）"
}

# ---------- 修復（--repair）----------
repair_mode() {
  banner
  say "修復を開始します"
  local had_auto=0 ob=1
  if autostart_installed && command -v launchctl >/dev/null 2>&1; then
    had_auto=1; ob="$(autostart_open_browser)"
    launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1
    ok "自動起動を一時停止しました"
  fi
  if healthy; then lsof -ti "tcp:$PORT" 2>/dev/null | xargs kill 2>/dev/null; sleep 1; ok "起動中のアプリを停止しました"; fi
  check_node
  update_code
  self_update
  ensure_shortcut
  # ダウンロードしたファイルの「隔離」属性を外す（開けなくなるのを防ぐ）
  xattr -dr com.apple.quarantine "$APP_DIR" 2>/dev/null
  [ -f "$HOME/Desktop/ポスティング起動.command" ] && xattr -d com.apple.quarantine "$HOME/Desktop/ポスティング起動.command" 2>/dev/null
  chmod +x "$APP_DIR/start-mac.command" "$HOME/Desktop/ポスティング起動.command" 2>/dev/null
  ensure_env
  say "部品を入れ直し（数分かかります）"
  clean_deps
  install_deps
  build_client
  if [ "$had_auto" = 1 ]; then
    say "自動起動を登録し直し"
    if register_autostart "$ob" && wait_and_open; then
      ok "修復が終わりました: http://localhost:$PORT（このウィンドウは閉じてOK）"; pause; return 0
    fi
    warn "自動起動が動かないため、このウィンドウで起動します"
    write_diagnostics "修復後も自動起動が応答しません"
    launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1; sleep 1
  fi
  pick_port
  ok "修復が終わりました。起動します"
  ( wait_and_open ) &
  printf '\n  \033[1m🌐 http://localhost:%s をブラウザで開きます。止めるときは Ctrl + C\033[0m\n\n' "$PORT"
  PORT="$PORT" npm --prefix server start || die "アプリが止まりました（上のエラーを確認してください）"
}

# ---------- 自動起動から呼ばれる（launchd）----------
service_mode() {
  echo "=== $(date '+%Y-%m-%d %H:%M:%S') 自動起動 ==="
  # Node.js の場所が変わっていても見つけられるように（macOS・Homebrew の更新対策）
  local nd
  for nd in /usr/local/bin /opt/homebrew/bin "$HOME/.volta/bin" $(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -V | tail -1); do
    [ -x "$nd/node" ] && case ":$PATH:" in *":$nd:"*) ;; *) PATH="$PATH:$nd" ;; esac
  done
  export PATH
  command -v node >/dev/null 2>&1 || { echo "✗ Node.js が見つかりません。ダブルクリックで「ポスティング起動」を開いてください"; exit 1; }
  # ログイン直後はネットワークの準備に少し時間がかかることがある
  local i last now
  # （応答の内容は問わず、つながれば次へ。-f を付けるとエラー応答で失敗扱いになるため付けない）
  for i in $(seq 1 20); do curl -s -o /dev/null --max-time 5 https://codeload.github.com && break; sleep 3; done
  # 直前（10分以内）に更新済みなら取得とビルドを省略（ダブルクリックからの再起動時など）
  last="$(cat "$APP_DIR/.last-update" 2>/dev/null || echo 0)"; now="$(date +%s)"
  if [ -d "$APP_DIR" ] && [ $((now - last)) -lt 600 ]; then
    cd "$APP_DIR" || exit 1
    echo "  （直前に更新済みのため取得を省略）"
    [ -f client/dist/index.html ] || build_client
  else
    update_code
    install_deps
    build_client
  fi
  [ -f .env ] || warn ".env がありません"
  # 町丁目の事前取得は裏で（アプリはすぐ使える）
  if [ "$PREFETCH_AREA" != "なし" ] && [ -n "$PREFETCH_AREA" ]; then
    nohup npm --prefix server run --silent towns:prefetch -- "$PREFETCH_AREA" >>"$LOG_DIR/posting-sys-prefetch.log" 2>&1 &
  fi
  if [ "${OPEN_BROWSER:-1}" = "1" ]; then ( wait_and_open ) & fi
  echo "  アプリを起動: http://localhost:$PORT"
  cd "$APP_DIR/server" || exit 1
  PORT="$PORT" exec node index.js
}

# ---------- 自動起動の登録・解除・状態 ----------
# LaunchAgent（ログイン時の自動起動）を作って登録する
register_autostart() {
  local open_browser="${1:-1}" node_dir
  node_dir="$(dirname "$(command -v node)")"
  mkdir -p "$(dirname "$PLIST")" "$LOG_DIR"
  # 登録済みなら一度解除し、ダブルクリックで起動中のアプリがあれば止める（自動起動側に切り替える）
  autostart_installed && launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1
  if healthy; then lsof -ti "tcp:$PORT" 2>/dev/null | xargs kill 2>/dev/null; sleep 1; fi
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$APP_DIR/start-mac.command</string>
    <string>--service</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$node_dir:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>APP_DIR</key><string>$APP_DIR</string>
    <key>PORT</key><string>$PORT</string>
    <key>PREFETCH_AREA</key><string>$PREFETCH_AREA</string>
    <key>OPEN_BROWSER</key><string>$open_browser</string>
    <key>LANG</key><string>ja_JP.UTF-8</string>
  </dict>
  <key>WorkingDirectory</key><string>$HOME</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$LOG_DIR/posting-sys.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/posting-sys.log</string>
</dict>
</plist>
PLIST
  plutil -lint "$PLIST" >/dev/null 2>&1 || return 1
  launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1
  launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST" 2>/dev/null || return 1
}

# 登録済みの自動起動の「ブラウザを開くか」を引き継ぐ
autostart_open_browser() {
  if grep -A1 'OPEN_BROWSER' "$PLIST" 2>/dev/null | grep -q '<string>0</string>'; then echo 0; else echo 1; fi
}

install_autostart() {
  local open_browser=1
  [ "${1:-}" = "--no-browser" ] && open_browser=0
  banner
  command -v launchctl >/dev/null 2>&1 || die "この機能は Mac 専用です（launchctl が見つかりません）"
  check_node
  update_code
  self_update
  ensure_env
  install_deps
  prefetch_fg
  build_client

  say "Macログイン時の自動起動を登録"
  register_autostart "$open_browser" || die "自動起動を登録できませんでした（システム設定 → 一般 → ログイン項目 で許可されているか確認してください）"
  ok "登録しました（次回から Mac にログインすると自動で起動します）"
  say "今すぐ起動します"
  if wait_and_open; then ok "起動しました: http://localhost:$PORT"
  else warn "応答がありません。ログを確認してください: $LOG_DIR/posting-sys.log"; fi
  printf '\n  解除するとき: bash %s --uninstall-autostart\n' "$SELF"
  pause
}

uninstall_autostart() {
  banner
  say "自動起動を解除"
  if autostart_installed; then
    launchctl bootout "gui/$(id -u)" "$PLIST" >/dev/null 2>&1 || launchctl unload -w "$PLIST" 2>/dev/null
    rm -f "$PLIST"
    ok "解除しました（アプリも停止しました）"
  else
    ok "自動起動は登録されていません"
  fi
  pause
}

show_status() {
  banner
  say "状態"
  if autostart_installed; then ok "自動起動: 登録済み（$PLIST）"; else warn "自動起動: 未登録"; fi
  if healthy; then ok "アプリ: 起動中 → http://localhost:$PORT"; else warn "アプリ: 停止中"; fi
  [ -f "$LOG_DIR/posting-sys.log" ] && echo "  ログ: $LOG_DIR/posting-sys.log"
  pause
}

main "$@"
exit $?
