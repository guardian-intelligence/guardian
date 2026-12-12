"""Independent check of the serialized network against the Policy.lean semantics.

The link is a hand-written translation, not a Lean verification of the runtime.
First prove the integer comparisons by coefficient normalization, then test the
whole Boolean cube, including impossible combinations. Finally check the linear
updates on a basis. The host commits only the selected registers on each action.
"""
from hashlib import sha256
from pathlib import Path
import numpy as np


def require(ok, why):
    if not ok:
        raise ValueError(why)


def verify(data, limit):
    require(len(data) == 2656, "wrong policy length")
    raw = np.frombuffer(data, dtype="<i2").astype(np.int64)
    tests, gates, actions = raw[:816].reshape(3, 16, 17)
    readout = raw[816:].reshape(16, 32)

    # For any integer x, w·x + b > 0 iff (w/g)·x ≥ floor(-b/g)+1
    # for g the positive gcd of w. Compare the complete normal forms.
    pc, gc, pt, gt, prompt, asked, same, a, b, left_a, left_b, turn, *_ = np.eye(16, dtype=np.int64)
    cost = prompt + asked
    expected = [(pc, limit), (gc, 16), (pt + cost, 513), (gt + cost, 2049),
                (cost, 513), (asked, 65), (-asked, 0), (same, 1), (a, 1), (b, 1),
                (left_a, 1), (left_b, 1), (turn, 1), (left_a, 2), (left_b, 2)]
    for i, (coeff, cutoff) in enumerate(expected):
        w, bias = tests[i, :16], tests[i, 16]
        g = int(np.gcd.reduce(abs(w)))
        require(g > 0 and np.array_equal(w // g, coeff) and -bias // g + 1 == cutoff,
                f"wrong integer comparison {i}")
    require(not tests[15].any(), "nonzero padding neuron")

    # A conservative superset of the runtime input range [0, 4096].
    # Bound every product and partial sum, including bias, for signed int32.
    cap = 2**31 - 1
    for matrix in (tests, readout):
        row_sum = abs(matrix[:, :16]).sum(axis=1)
        other = abs(matrix[:, 16:]).sum(axis=1)
        require(np.all(row_sum * (2**20) + other <= cap), "input overflow risk")
    for layer in (gates, actions):
        require(np.all(abs(layer).sum(axis=1) <= cap), "Boolean layer overflow risk")

    bits = ((np.arange(2**15)[:, None] >> np.arange(16)) & 1).astype(bool)
    pc, gc, pt, gt, long, high, low, same, a, b, run_a, run_b, turn, many_a, many_b, _ = bits.T
    invalid = long | high | low
    rate = pc | gc | pt | gt
    busy = same | (a & b)
    valid = ~invalid & ~rate
    admit = valid & ~busy
    grant_a = run_a & (~run_b | ~turn)
    grant_b = run_b & (~run_a | turn)
    want = np.zeros_like(bits)
    want[:, :9] = np.column_stack((
        invalid, ~invalid & rate, valid & busy, admit & ~a, admit & a,
        grant_a, grant_b, grant_a & ~many_a, grant_b & ~many_b))
    got = bits
    for layer in (gates, actions):
        got = (got @ layer[:, :16].T + layer[:, 16]) > 0
    if not np.array_equal(got, want):
        row, bit = np.argwhere(got != want)[0]
        raise ValueError(f"control mismatch at predicate mask {row}, output {bit}")

    # Candidate registers for admission and decode. EOS and cancellation
    # retire the slot outside this readout, as does a last-token flag.
    x, y = np.eye(32, dtype=np.int64).reshape(2, 16, 32)
    charged = y[3] + y[4]
    cost = x[4] + x[5]
    updates = np.stack((x[0] + charged, x[1] + charged, x[2] + cost, x[3] + cost,
                        x[9] - y[5], x[10] - y[6], y[5], x[5]))
    require(np.array_equal(readout[:8], updates) and not readout[8:].any(), "wrong register update")


if __name__ == "__main__":
    for name, limit in (("strict", 1), ("normal", 4)):
        data = Path(__file__).with_name(name + ".weights").read_bytes()
        verify(data, limit)
        print(f"PASS {name} cap={limit}: 15 affine tests, 32768 masks, 32 basis vectors, "
              f"int32 safe for features in [0, 2^20], sha256={sha256(data).hexdigest()}")
    bad = bytearray(data)
    bad[32:34] = (-9).to_bytes(2, "little", signed=True)  # relax 4 to 5 requests
    try:
        verify(bad, 4)
    except ValueError as e:
        print("PASS rejected changed request cap:", e)
    else:
        raise RuntimeError("accepted a changed cap")
