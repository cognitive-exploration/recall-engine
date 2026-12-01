#!/bin/sh
# 使い方: ./run.sh <MCモジュール名> <cfg名>
J=$(dirname "$0")/../.tools/tla2tools.jar
java -XX:+UseParallelGC -cp "$J" tlc2.TLC -noGenerateSpecTE -workers auto -metadir "states/$2" -config "$2.cfg" "$1.tla" 2>&1 \
 | grep -vE "^(Semantic processing|Parsing file|Starting|Implied-temporal|Progress|Checking temporal|Finished checking|The depth|The average|Running|TLC2 Version|Computing|Model checking completed\.)" | grep -v '^$'
