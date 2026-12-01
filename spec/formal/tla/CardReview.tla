----------------------------- MODULE CardReview -----------------------------
(***************************************************************************)
(* カードの復習状態と出題規則。                                          *)
(*                                                                         *)
(* 対象：SM-01 カードの復習状態                                           *)
(* 検証する規則：INV-01, INV-02, INV-06, INV-07, BR-MD-09,                *)
(*       BR-SC-02/04（間隔の範囲）, BR-SC-07（兄弟の分離）,                *)
(*       BR-SC-10（前提と兄弟の導入順）, BR-SC-11（新規の上限）           *)
(*                                                                         *)
(* 状態は変数 cs に持つが、INV-02 として「原記録 log を最初から再生した  *)
(* 結果と常に一致する」ことを検査する。遊びの記録を除いて再生しても      *)
(* 同じになることで BR-MD-09 を検査する。                                 *)
(*                                                                         *)
(* 間隔の倍率は 06 §2.1 の初期値（2.5・1.2・0.3）を整数で表す。          *)
(* 揺らぎ（BR-SC-03）と期日前の出題（BR-SC-15）は扱わない。               *)
(*                                                                         *)
(* EnforceSiblings / EnforceOrder = FALSE は、その規則を外した構成で、    *)
(* 対応する不変条件が実際に違反を検出することを確かめるためのもの。      *)
(* ResumeLiteral = TRUE は初版の SM-01（出題したことがあれば復習待ちへ    *)
(* 戻す）。間隔のないカードが復習待ちに入ることを示す（DEC-009）。        *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Cards,          \* カード
    Note,           \* [Cards -> ノート]：同じノートのカードは兄弟
    Order,          \* [Cards -> Nat]：ノートの中のカード型の導入順
    Prereq,         \* [Cards -> SUBSET Cards]：前提（先に導入しておくカード）
    NewLimit,       \* 1 学習日の新規の上限
    MaxInterval,    \* 間隔の上限
    MaxDay,         \* 検査する学習日の数
    MaxLog,         \* 記録の最大件数（状態空間を有限にする）
    EnforceSiblings,
    EnforceOrder,
    ResumeLiteral

Ratings == {"quick", "slow", "fail"}       \* 即時想起・遅い想起・未想起
Kinds   == {"normal", "play", "suspend", "resume", "retire"}
States  == {"new", "learning", "review", "relearn", "suspended", "retired"}
Stopped == {"suspended", "retired"}

Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b

VARIABLES day, cs, log
vars == <<day, cs, log>>

CardRec == [st: States, ivl: Nat, due: Nat, last: Nat, lapse: Nat,
            seen: BOOLEAN, introDay: Nat, gradDay: Nat]
InitCard == [st |-> "new", ivl |-> 0, due |-> 0, last |-> 0, lapse |-> 0,
             seen |-> FALSE, introDay |-> 0, gradDay |-> 0]
InitCS == [c \in Cards |-> InitCard]

(* 復習待ちへ移す（間隔 iv、期日 d + iv） *)
Graduate(s, d, iv) ==
    [s EXCEPT !.st = "review", !.ivl = iv, !.due = d + iv, !.last = d,
              !.gradDay = IF s.gradDay = 0 THEN d ELSE s.gradDay]

(* 06 §2.1：通常の出題の結果 *)
Apply(s, r, d) ==
    LET s0 == IF s.st = "new"
                THEN [s EXCEPT !.st = "learning", !.seen = TRUE, !.introDay = d]
                ELSE s
    IN CASE s0.st = "learning" ->
              IF r = "fail" THEN [s0 EXCEPT !.last = d] ELSE Graduate(s0, d, 1)
         [] s0.st = "review" ->
              (CASE r = "quick" ->
                     LET B == Max(s0.ivl, d - s0.last)
                     IN Graduate(s0, d, Min(MaxInterval, Max(B + 1, (B * 5) \div 2)))
                [] r = "slow" ->
                     Graduate(s0, d, Min(MaxInterval, Max(s0.ivl + 1, (s0.ivl * 6) \div 5)))
                [] r = "fail" ->
                     [s0 EXCEPT !.st = "relearn", !.lapse = s0.ivl, !.last = d])
         [] s0.st = "relearn" ->
              IF r = "fail" THEN [s0 EXCEPT !.last = d]
              ELSE Graduate(s0, d, Max(1, (s0.lapse * 3) \div 10))

Resume(s, d) ==
    IF ~s.seen THEN [s EXCEPT !.st = "new"]
    ELSE IF ResumeLiteral \/ s.gradDay > 0 THEN [s EXCEPT !.st = "review", !.due = d]
    ELSE [s EXCEPT !.st = "learning"]

(* 1 件の記録がカードの状態に与える効果 *)
Effect(s, e) ==
    CASE e.kind = "normal"  -> Apply(s, e.rating, e.day)
      [] e.kind = "play"    -> s
      [] e.kind = "suspend" -> [s EXCEPT !.st = "suspended"]
      [] e.kind = "resume"  -> Resume(s, e.day)
      [] e.kind = "retire"  -> [s EXCEPT !.st = "retired"]

(* 原記録を最初から再生する *)
RECURSIVE Replay(_)
Replay(L) ==
    IF L = << >> THEN InitCS
    ELSE LET p == Replay(SubSeq(L, 1, Len(L) - 1))
             e == L[Len(L)]
         IN [p EXCEPT ![e.card] = Effect(p[e.card], e)]

(* BR-SC-10・BR-SC-11：新しいカードを導入してよいか *)
CanIntroduce(c) ==
    /\ Cardinality({x \in Cards : cs[x].introDay = day}) < NewLimit
    /\ \A p \in Prereq[c] : cs[p].seen
    /\ EnforceOrder =>
         \A s \in Cards : (Note[s] = Note[c] /\ Order[s] < Order[c])
                          => (cs[s].gradDay > 0 /\ cs[s].gradDay < day)

(* BR-SC-07：今日、兄弟カードをまだ出していない *)
NoSiblingToday(c) ==
    \A i \in 1..Len(log) :
        (log[i].kind = "normal" /\ log[i].day = day /\ log[i].card # c)
        => Note[log[i].card] # Note[c]

Presentable(c) ==
    /\ \/ cs[c].st = "new" /\ CanIntroduce(c)
       \/ cs[c].st \in {"learning", "relearn"}
       \/ cs[c].st = "review" /\ cs[c].due <= day
    /\ EnforceSiblings => NoSiblingToday(c)

Record(c, k, r) ==
    /\ Len(log) < MaxLog
    /\ LET e == [card |-> c, kind |-> k, rating |-> r, day |-> day]
       IN /\ log' = Append(log, e)
          /\ cs' = [cs EXCEPT ![c] = Effect(cs[c], e)]
    /\ UNCHANGED day

Init ==
    /\ day = 1
    /\ cs = InitCS
    /\ log = << >>

NextDay == day < MaxDay /\ day' = day + 1 /\ UNCHANGED <<cs, log>>

Next ==
    \/ NextDay
    \/ \E c \in Cards, r \in Ratings : Presentable(c) /\ Record(c, "normal", r)
    \/ \E c \in Cards, r \in Ratings :
          cs[c].seen /\ cs[c].st \notin Stopped /\ r = "quick" /\ Record(c, "play", r)
    \/ \E c \in Cards : cs[c].st \notin Stopped /\ Record(c, "suspend", "none")
    \/ \E c \in Cards : cs[c].st = "suspended" /\ Record(c, "resume", "none")
    \/ \E c \in Cards : cs[c].st # "retired" /\ Record(c, "retire", "none")

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* 不変条件 *)

TypeOK ==
    /\ day \in 1..MaxDay
    /\ cs \in [Cards -> CardRec]
    /\ Len(log) <= MaxLog

(* INV-02：状態は原記録から一意に求まる *)
Inv_02_Replay == cs = Replay(log)

(* BR-MD-09：遊びの記録を除いて再生しても同じ状態になる *)
Inv_MD09_PlayNoEffect ==
    cs = Replay(SelectSeq(log, LAMBDA e : e.kind # "play"))

(* INV-06：保留・退役のカードは出題しない（遊びも含む） *)
Inv_06_NotStopped ==
    \A i \in 1..Len(log) :
        log[i].kind \in {"normal", "play"}
        => Replay(SubSeq(log, 1, i - 1))[log[i].card].st \notin Stopped

(* BR-SC-02/04：復習待ちのカードは 1 以上・上限以下の間隔を持つ *)
Inv_SC04_Interval ==
    \A c \in Cards : cs[c].st = "review" => cs[c].ivl \in 1..MaxInterval

(* BR-SC-07：同じ学習日に兄弟カードを出していない *)
Inv_SC07_Siblings ==
    \A i, j \in 1..Len(log) :
        (/\ log[i].kind = "normal" /\ log[j].kind = "normal"
         /\ log[i].day = log[j].day /\ log[i].card # log[j].card)
        => Note[log[i].card] # Note[log[j].card]

(* BR-SC-10：前提を導入してから導入した *)
Inv_SC10_Prereq ==
    \A c \in Cards : cs[c].seen => \A p \in Prereq[c] : cs[p].seen

(* BR-SC-10：兄弟の二枚目は、一枚目が復習待ちになった翌学習日以降に導入した *)
Inv_SC10_SiblingOrder ==
    \A c, s \in Cards :
        (cs[c].seen /\ Note[s] = Note[c] /\ Order[s] < Order[c])
        => (cs[s].gradDay > 0 /\ cs[s].gradDay < cs[c].introDay)

(* BR-SC-11：1 学習日の導入数は上限以下 *)
Inv_SC11_NewLimit ==
    \A d \in 1..MaxDay : Cardinality({c \in Cards : cs[c].introDay = d}) <= NewLimit

(* INV-07：励ましの指標は自己評価の値に依存しない。                       *)
(* 指標（学習した日数・評価した枚数・導入したカード数）を、評価の値を     *)
(* すべて「即時想起」に書き換えた記録から計算しても同じになる。           *)
StudyDays(L)  == {L[i].day : i \in {k \in 1..Len(L) : L[k].kind = "normal"}}
Reviewed(L)   == Cardinality({i \in 1..Len(L) : L[i].kind = "normal"})
Introduced(L) == Cardinality({c \in Cards : Replay(L)[c].seen})
Relabel(L)    == [i \in 1..Len(L) |-> [L[i] EXCEPT !.rating =
                     IF L[i].kind = "normal" THEN "quick" ELSE L[i].rating]]
Inv_07_RewardIgnoresRating ==
    /\ StudyDays(log) = StudyDays(Relabel(log))
    /\ Reviewed(log) = Reviewed(Relabel(log))
    /\ Introduced(log) = Introduced(Relabel(log))

(* 行動の性質 *)

(* INV-01：記録は追記だけ *)
AppendOnly == [][Len(log') >= Len(log) /\ SubSeq(log', 1, Len(log)) = log]_vars

(* 退役したカードは戻らない *)
RetiredStays == [][\A c \in Cards : cs[c].st = "retired" => cs'[c].st = "retired"]_vars
=============================================================================
