--------------------------- MODULE MC_CardReview ---------------------------
(* 検査用の具体値。a1・a2 は同じノートの兄弟（a1 が先）、b1 は a1 を前提とする別ノート。 *)
EXTENDS CardReview
CONSTANTS a1, a2, b1
MCCards  == {a1, a2, b1}
MCNote   == [c \in MCCards |-> IF c = b1 THEN "B" ELSE "A"]
MCOrder  == [c \in MCCards |-> IF c = a2 THEN 2 ELSE 1]
MCPrereq == [c \in MCCards |-> IF c = b1 THEN {a1} ELSE {}]
=============================================================================
