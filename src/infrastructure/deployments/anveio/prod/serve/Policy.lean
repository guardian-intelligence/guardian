import Std

/-!
Admission and scheduling semantics for one process.

Assumptions: counts refer to one fixed window. The host canonicalizes the peer,
tokenizes the prompt accurately, supplies truthful occupancy flags and serializes
check-and-charge. A denied request leaves the ledger unchanged. No refund or
bucket eviction occurs within a window. The host performs at most one decode
per grant, reports EOS and cancellation faithfully, and does not restore old
state. The token bound is per slot between admissions. Alternation concerns
dispatches, not elapsed time. This file does not verify HTTP, the native model,
the clock, the host, or the serialization of the controller weights.
-/

namespace Coset.Serve

structure Request where
  peer : Nat
  prompt : Nat
  asked : Nat
  samePeerRunning : Bool
  busyA : Bool
  busyB : Bool

def cost (r : Request) := r.prompt + r.asked

-- The accepted history is a proof device. The server need only hold counters.
def tokens : List Request → Nat
  | [] => 0
  | r :: rs => tokens rs + cost r

def forPeer (p : Nat) (rs : List Request) := rs.filter fun r => r.peer == p

def fits (limit : Nat) (rs : List Request) (r : Request) : Prop :=
  (forPeer r.peer rs).length < limit ∧ rs.length < 16 ∧
  tokens (forPeer r.peer rs) + cost r ≤ 512 ∧ tokens rs + cost r ≤ 2048 ∧
  cost r ≤ 512 ∧ 1 ≤ r.asked ∧ r.asked ≤ 64 ∧
  r.samePeerRunning = false ∧ (r.busyA = false ∨ r.busyB = false)

inductive Accepted (limit : Nat) : List Request → Prop
  | empty : Accepted limit []
  | add {rs r} : Accepted limit rs → fits limit rs r → Accepted limit (r :: rs)

-- False selects A, true selects B.
def chooseB (r : Request) := r.busyA

theorem free_slot {limit rs r} (ok : fits limit rs r) :
    r.samePeerRunning = false ∧
    ((chooseB r = false ∧ r.busyA = false) ∨
     (chooseB r = true ∧ r.busyA = true ∧ r.busyB = false)) := by
  obtain ⟨_, _, _, _, _, _, _, same, free⟩ := ok
  refine ⟨same, ?_⟩
  unfold chooseB
  cases h : r.busyA <;> simp_all

/-- The proof holds for arbitrary natural limits, including 1 and 4. -/
theorem budget {limit rs} (h : Accepted limit rs) :
    rs.length ≤ 16 ∧ tokens rs ≤ 2048 ∧
    (∀ p, (forPeer p rs).length ≤ limit ∧ tokens (forPeer p rs) ≤ 512) ∧
    (∀ r ∈ rs, cost r ≤ 512 ∧ 1 ≤ r.asked ∧ r.asked ≤ 64 ∧
      r.samePeerRunning = false ∧ (r.busyA = false ∨ r.busyB = false)) := by
  induction h with
  | empty => simp [forPeer, tokens]
  | @add rs r _ ok ih =>
    obtain ⟨pc, gc, pt, gt, valid⟩ := ok
    refine ⟨gc, gt, ?_, ?_⟩
    · intro p
      by_cases e : r.peer = p
      · subst p
        have same : forPeer r.peer (r :: rs) = r :: forPeer r.peer rs := by
          simp [forPeer]
        rw [same]
        exact ⟨pc, pt⟩
      · have other : forPeer p (r :: rs) = forPeer p rs := by simp [forPeer, e]
        rw [other]
        exact ih.2.2.1 p
    · intro x mem
      rcases List.mem_cons.mp mem with eq | prev
      · exact eq.symm ▸ valid
      · exact ih.2.2.2 x prev

structure Work where
  a : Nat
  b : Nat
  preferB : Bool

def grantA (w : Work) : Bool := decide (w.a > 0 ∧ (w.b = 0 ∨ w.preferB = false))
def grantB (w : Work) : Bool := decide (w.b > 0 ∧ (w.a = 0 ∨ w.preferB = true))

theorem exclusive (w : Work) : ¬(grantA w = true ∧ grantB w = true) := by
  simp only [grantA, grantB, decide_eq_true_eq]
  cases w.preferB <;> simp <;> omega

theorem work_conserving (w : Work) :
    (grantA w = true ∨ grantB w = true) ↔ w.a > 0 ∨ w.b > 0 := by
  simp only [grantA, grantB, decide_eq_true_eq]
  cases w.preferB <;> simp <;> omega

structure Event where
  cancelA : Bool
  cancelB : Bool
  eos : Bool

def debit (n : Nat) (grant cancel eos : Bool) : Nat :=
  if cancel || (grant && eos) then 0 else n - grant.toNat

def advance (w : Work) (e : Event) : Work :=
  ⟨debit w.a (grantA w) e.cancelA e.eos,
   debit w.b (grantB w) e.cancelB e.eos, grantA w⟩

theorem terminate (n : Nat) (g c eos : Bool) :
    (c = true ∨ (g = true ∧ (n = 1 ∨ eos = true))) → debit n g c eos = 0 := by
  cases g <;> cases c <;> cases eos <;> simp [debit] <;> omega

theorem alternate (w : Work) (e : Event)
    (both : w.a > 0 ∧ w.b > 0)
    (stay : (advance w e).a > 0 ∧ (advance w e).b > 0) :
    grantA (advance w e) = grantB w ∧ grantB (advance w e) = grantA w := by
  have turn : (advance w e).preferB = grantA w := rfl
  simp [grantA, grantB, both.1, both.2, stay.1, stay.2,
    Nat.ne_of_gt both.1, Nat.ne_of_gt both.2, Nat.ne_of_gt stay.1,
    Nat.ne_of_gt stay.2, turn]

private theorem debit_bound (n : Nat) (g c eos : Bool) (ok : g = true → n > 0) :
    g.toNat + debit n g c eos ≤ n := by
  cases g <;> cases c <;> cases eos <;> simp_all [debit] <;> omega

def issued (grant : Work → Bool) : Work → List Event → Nat
  | _, [] => 0
  | w, e :: es => (grant w).toNat + issued grant (advance w e) es

/-- Arbitrary prefixes, including cancellations and early EOS, without refills. -/
theorem token_bound (w : Work) (events : List Event) :
    issued grantA w events ≤ w.a ∧ issued grantB w events ≤ w.b := by
  induction events generalizing w with
  | nil => simp [issued]
  | cons e es ih =>
    have a : (grantA w).toNat + (advance w e).a ≤ w.a :=
      debit_bound _ _ _ _ (by simp only [grantA, decide_eq_true_eq]; exact And.left)
    have b : (grantB w).toNat + (advance w e).b ≤ w.b :=
      debit_bound _ _ _ _ (by simp only [grantB, decide_eq_true_eq]; exact And.left)
    specialize ih (advance w e)
    simp only [issued]
    omega

#print axioms free_slot
#print axioms budget
#print axioms exclusive
#print axioms work_conserving
#print axioms terminate
#print axioms alternate
#print axioms token_bound
end Coset.Serve
