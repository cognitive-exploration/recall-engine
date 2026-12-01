#!/usr/bin/env bash
# gh-pages ブランチの一部を差し替えて push する（GitHub Pages はこのブランチから配信する）。
#
#   publish-pages.sh production <ビルド済みのフォルダ>   … 本番（ルート）を差し替える。preview/ は残す
#   publish-pages.sh preview/pr-12 <ビルド済みのフォルダ> … 試作版を差し替える
#   publish-pages.sh preview/pr-12                       … 試作版を消す（PR を閉じたとき）
#
# 同時に走った別の実行と push がぶつかったら、取り直してやり直す。
set -euo pipefail

target=${1:?差し替える場所を指定してください}
src=${2:-}
if [[ "$target" != production && ! "$target" =~ ^preview/[a-z0-9][a-z0-9-]*$ ]]; then
  echo "差し替える場所が不正です：$target" >&2
  exit 1
fi
if [[ -n "$src" ]]; then src=$(cd "$src" && pwd); fi

work=$(mktemp -d)
cleanup() { git worktree remove --force "$work" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT

for attempt in 1 2 3 4 5; do
  git worktree remove --force "$work" 2>/dev/null || true
  rm -rf "$work"
  if git fetch --depth 1 origin +refs/heads/gh-pages:refs/remotes/origin/gh-pages 2>/dev/null; then
    git worktree add --detach "$work" origin/gh-pages
  else
    # 初回：履歴を持たない gh-pages を作る
    git worktree add --detach "$work"
    git -C "$work" checkout --orphan gh-pages-init
    git -C "$work" rm -rfq . || true
  fi

  if [[ "$target" == production ]]; then
    find "$work" -mindepth 1 -maxdepth 1 ! -name .git ! -name preview ! -name .nojekyll -exec rm -rf {} +
    cp -R "$src"/. "$work"/
  else
    rm -rf "${work:?}/$target"
    if [[ -n "$src" ]]; then
      mkdir -p "$work/$target"
      cp -R "$src"/. "$work/$target"/
    fi
  fi
  touch "$work/.nojekyll" # Jekyll に通さず、そのまま配信する

  git -C "$work" add -A
  if git -C "$work" diff --cached --quiet; then
    echo "変更なし：$target"
    exit 0
  fi
  git -C "$work" -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit -qm "${target} を$([[ -n "$src" ]] && echo 更新 || echo 削除)（${GITHUB_SHA:-local}）"
  if git -C "$work" push origin HEAD:refs/heads/gh-pages; then
    echo "公開しました：$target"
    exit 0
  fi
  echo "push がぶつかったのでやり直します（${attempt} 回目）" >&2
  sleep $((attempt * 3))
done

echo "push できませんでした" >&2
exit 1
