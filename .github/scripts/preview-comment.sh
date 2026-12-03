#!/usr/bin/env bash
# PR に試作版の URL・画面テストの結果・画面を書く。コメントは 1 つだけにして、push のたびに書き換える。
#
#   PR=12 CHANNEL=pr-12 COMMIT=<sha> PAGES_URL=https://…/recall-engine/ E2E_OUTCOME=success|failure \
#     preview-comment.sh <画面のフォルダ>
set -euo pipefail

shots_dir=${1:-}
marker='<!-- recall-engine-preview -->'
base="${PAGES_URL}preview/${CHANNEL}/"
short=${COMMIT:0:7}

case "${E2E_OUTCOME:-}" in
  success) result='✅ 画面テスト：通過' ;;
  failure) result='❌ 画面テスト：失敗（Actions のログと、下の画面を見てください）' ;;
  *) result='⚠️ 画面テスト：実行されていません' ;;
esac

{
  echo "$marker"
  echo "**試作版**：${base}"
  echo
  echo "- 対象のコミット：\`${short}\`（push のたびに更新。反映まで 1〜2 分）"
  echo "- 学習記録は本番と別に保存されます。PR を閉じると試作版は消えます。"
  echo "- ${result}"
  if [[ -n "$shots_dir" && -d "$shots_dir" ]] && compgen -G "$shots_dir/*.png" >/dev/null; then
    echo
    echo "<details open><summary>画面（スマホの画面サイズ・画面テストで撮影）</summary>"
    echo
    echo "| | |"
    echo "| --- | --- |"
    row=()
    for f in "$shots_dir"/*.png; do
      name=$(basename "$f" .png)
      row+=("<b>${name}</b><br><img src=\"${base}_check/${name}.png?v=${short}\" width=\"240\">")
      if (( ${#row[@]} == 2 )); then
        echo "| ${row[0]} | ${row[1]} |"
        row=()
      fi
    done
    if (( ${#row[@]} == 1 )); then echo "| ${row[0]} | |"; fi
    echo
    echo "画像が出ないときは、Pages の反映を待ってから開き直してください。"
    echo "</details>"
  fi
} > /tmp/preview-comment.md

id=$(gh api "repos/${GITHUB_REPOSITORY}/issues/${PR}/comments" --paginate \
  -q ".[] | select(.body | startswith(\"${marker}\")) | .id" | head -1)
if [[ -n "$id" ]]; then
  gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/comments/${id}" -F body=@/tmp/preview-comment.md >/dev/null
  echo "コメントを書き換えました：${id}"
else
  gh pr comment "$PR" --body-file /tmp/preview-comment.md
fi
