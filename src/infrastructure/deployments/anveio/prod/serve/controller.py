"""Fixed integer executor and matched direct implementation of the same interface."""
from hashlib import sha256
from struct import iter_unpack

APPROVED = frozenset({
    "db4fac96bee9f99280ee961f13043d02cc0ac06da70bd611cd0eb38f52443568",
    "0e3c523739cb7586ff186175555f02b8935210e1070d6caf02a18aecfd2631bb",
})


def sparse(data, columns):
    return [tuple((i,k) for i,k in enumerate(row) if k)
            for row in iter_unpack(f"<{columns}h", data)]


class Controller:
    def __init__(self, blob):
        if sha256(blob).hexdigest() not in APPROVED:
            raise ValueError("Unapproved policy")
        self.layers = [sparse(blob[i:i+544],17) for i in (0,544,1088)]
        self.readout = sparse(blob[1632:],32)

    def __call__(self, *inputs):
        if len(inputs) != 12 or not all(0 <= i <= 4096 for i in inputs):
            raise ValueError("Bad device input")
        x = [*inputs,0,0,0,0]
        y = x
        for layer in self.layers:
            z = [*y,1]
            y = [int(sum(z[i]*w for i,w in row)>0) for row in layer]
        z = x+y
        return y,[sum(z[i]*w for i,w in row) for row in self.readout]


def reference(n,gn,t,gt,p,m,same,a,b,left_a,left_b,turn):
    cost = p+m
    bad = cost>512 or not 1<=m<=64
    rate = not bad and (n>=4 or gn>=16 or t+cost>512 or gt+cost>2048)
    busy = not (bad or rate) and (same or (a and b))
    accept = not (bad or rate or busy)
    ga = left_a>0 and (not left_b or not turn)
    gb = left_b>0 and (not left_a or turn)
    y = [bad, rate, busy, accept and not a, accept and a, ga, gb,
         ga and left_a==1, gb and left_b==1]
    return [int(v) for v in y]+[0]*7, [
        n+accept, gn+accept, t+cost, gt+cost, left_a-ga, left_b-gb, int(ga), m,
    ]+[0]*8
