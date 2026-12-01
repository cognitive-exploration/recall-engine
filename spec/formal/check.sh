#!/bin/sh
# 形式仕様の一括検証。
#   各構成を TLC で検査し、期待どおり「成立」または「既知の違反を再現」するかを確かめる。
# 期待と異なる結果が一つでもあれば終了コード 1。
#
# 必要なもの：Java 11 以上。tla2tools.jar がなければ取得する。
set -u
cd "$(dirname "$0")"
JAR=.tools/tla2tools.jar
TLA_VERSION=v1.8.0

if [ ! -f "$JAR" ]; then
  echo "tla2tools.jar ($TLA_VERSION) を取得します"
  mkdir -p .tools
  curl -fsSL -o "$JAR" "https://github.com/tlaplus/tlaplus/releases/download/$TLA_VERSION/tla2tools.jar" || exit 1
fi

fail=0
# 形式: モジュール 構成 期待（pass または 違反する性質の名前）
while read -r module cfg expect; do
  case "$module" in ''|'#'*) continue ;; esac
  out=$(cd tla && ./run.sh "$module" "$cfg")
  if echo "$out" | grep -q "^Error: TLC threw\|^Error: The error occurred"; then
    got=error
  elif echo "$out" | grep -q "is violated\|was violated"; then
    got=$(echo "$out" | sed -nE 's/.*(Invariant|Temporal property|Action property) ([A-Za-z0-9_]+) (is|was) violated.*/\2/p' | head -1)
    [ -z "$got" ] && got=violated
  elif echo "$out" | grep -q "distinct states found"; then
    got=pass
  else
    got=error
  fi
  states=$(echo "$out" | sed -n 's/.* \([0-9]*\) distinct states found.*/\1/p' | head -1)
  if [ "$got" = "$expect" ]; then mark=OK; else mark=NG; fail=1; fi
  printf '%-3s %-16s %-26s 期待=%-24s 結果=%s %s\n' "$mark" "$module" "$cfg" "$expect" "$got" "${states:+($states states)}"
  [ "$got" = error ] && echo "$out" | tail -20
done <<'LIST'
# カードの復習状態と出題規則（SM-01）
MC_CardReview CardReview                pass
MC_CardReview CardReview_NoSiblingRule  Inv_SC07_Siblings
MC_CardReview CardReview_NoOrderRule    Inv_SC10_SiblingOrder
MC_CardReview CardReview_ResumeLiteral  Inv_SC04_Interval
LIST

exit $fail
