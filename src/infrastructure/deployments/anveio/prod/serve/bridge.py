"""Unroll controller bytes into exact integer expressions for Lean 4.36.0.

Trusted boundary: this straight-line translator, byte decoding and ABI. Each
theorem checks the emitted arithmetic against the original Policy.lean file.
Run verify_policy.py separately for finite-width bounds and the other outputs.
"""
from hashlib import sha256
from pathlib import Path
from struct import unpack

ROOT = Path(__file__).resolve().parent


def dot(weights, values):
    terms = [f"({k} : Int) * ({x} : Int)" for k, x in zip(weights, values, strict=True) if k]
    return "(" + (" + ".join(terms) or "(0 : Int)") + ")"


def test(row, xs):
    # Compare positive and negative parts of the signed dot product in Nat.
    def part(sign):
        terms = [f"{k*sign} * ({x})" for k,x in zip(row,xs,strict=True) if k*sign>0]
        return "(" + (" + ".join(terms) or "0") + ")"
    return f"(decide ({part(-1)} < {part(1)}))"


def generate(name, cap):
    data = (ROOT / (name + ".weights")).read_bytes()
    raw = iter(unpack("<1328h", data))
    inputs = ["(forPeer r.peer rs).length", "rs.length", "tokens (forPeer r.peer rs)",
              "tokens rs", "r.prompt", "r.asked", "r.samePeerRunning.toNat",
              "r.busyA.toNat", "r.busyB.toNat", "w.a", "w.b", "w.preferB.toNat"] + ["0"] * 4
    state = inputs
    for _ in range(3):
        bits = [test([next(raw) for _ in range(17)], state + ['1'])
                for _ in range(16)]
        state = [x + ".toNat" for x in bits]
    for i in range(3, 9):
        state[i] = f"(y{i} {'rs r' if i < 5 else 'w'}).toNat"
    regs = [dot([next(raw) for _ in range(32)], inputs + state) for _ in range(16)]
    out = [f"-- {name}.weights  {sha256(data).hexdigest()}", f"namespace {name}"]
    args = "(rs : List Request) (r : Request)"
    for i in (3, 4):
        out.append(f"def y{i} {args} : Bool := {bits[i]}")
    for i in (5, 6, 7, 8):
        out.append(f"def y{i} (w : Work) : Bool := {bits[i]}")
    out.append(f"""
theorem admitted {args} :
    (y3 rs r = true ∨ y4 rs r = true) ↔ fits {cap} rs r := by
  cases h : r.busyA <;> simp [y3,y4,fits,cost,Nat.lt_one_iff,h,bpos,-List.length_eq_zero_iff] <;> grind

theorem granted (w : Work) : y5 w = grantA w ∧ y6 w = grantB w := by
  by_cases ha : 0 < w.a <;> by_cases hb : 0 < w.b <;> cases t : w.preferB <;>
    simp [y5,y6,grantA,grantB,ha,hb,t] <;> omega

theorem slots {args} (ok : fits {cap} rs r) :
    y3 rs r = !chooseB r ∧ y4 rs r = chooseB r := by
  have yes := (admitted rs r).mpr ok
  cases h : r.busyA <;> simp [y3,y4,Nat.lt_one_iff,h,bpos,chooseB] at yes ⊢ <;> grind

theorem charge {args} (ok : fits {cap} rs r) :
    {regs[0]} = ((forPeer r.peer rs).length : Int) + 1 ∧
    {regs[1]} = (rs.length : Int) + 1 ∧
    {regs[2]} = (tokens (forPeer r.peer rs) : Int) + cost r ∧
    {regs[3]} = (tokens rs : Int) + cost r ∧
    {regs[7]} = (r.asked : Int) := by
  obtain ⟨ha,hb⟩ := slots rs r ok
  cases h : chooseB r <;> simp [ha,hb,h,cost,Int.add_assoc]

theorem debitRegs (w : Work) :
    {regs[4]} = (w.a : Int) - (grantA w).toNat ∧
    {regs[5]} = (w.b : Int) - (grantB w).toNat ∧
    {regs[6]} = ((grantA w).toNat : Int) := by
  simp [(granted w).1, (granted w).2, Int.sub_eq_add_neg]

theorem finalStep (w : Work) :
    (y7 w = true ↔ grantA w = true ∧ w.a = 1) ∧
    (y8 w = true ↔ grantB w = true ∧ w.b = 1) := by
  rcases w with ⟨(_ | _ | a), (_ | _ | b), (_ | _)⟩ <;>
    simp [y7,y8,grantA,grantB]

#print axioms finalStep
#print axioms slots
#print axioms charge
#print axioms debitRegs
#print axioms admitted
#print axioms granted
end {name}
""")
    return "\n".join(out)


if __name__ == "__main__":
    target = ROOT / "build" / "Bridge.lean"
    target.parent.mkdir(exist_ok=True)
    target.write_text((ROOT / "Policy.lean").read_text() +
        "\nnamespace Coset.Serve\nset_option maxHeartbeats 500000\ntheorem bpos (b : Bool) : 0 < b.toNat ↔ b = true := by cases b <;> decide\n" +
        "\n".join(generate(name, cap) for name, cap in [("strict", 1), ("normal", 4)]) +
        "\nend Coset.Serve\n")
    print("Generated", target.name)
