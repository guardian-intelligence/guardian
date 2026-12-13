# Anveio inference pilot

The Anveio apex routes exact paths to two inference deployments and a small
document service. Each runs one replica.
The site, contact flow, privacy page and Coset research subdomain are unchanged.
The inference pods must run on distinct nodes. The weighted arm shares the
existing Coset worker at background priority. The baseline runs on the
management host. Neither host is reserved for this experiment. Both use the same pinned Qwen 4B image and
CPU engine, no prompt cache, greedy sampling, two private contexts and the
same 512-token window. The only experimental variable is how the admission and
token scheduling decisions are evaluated. The baseline runs direct Python
conditions. The main endpoint evaluates the sparse integer network embedded in
the GGUF. Neither endpoint forwards requests to the other.

| Endpoint under https://anveio.com | Purpose |
| --- | --- |
| /v1/chat/completions, /v1/models, /v1/health | Weighted controller |
| /baseline/v1/chat/completions, /baseline/v1/models, /baseline/v1/health | Direct reference |
| /models, /chat/completions | Provider feed and chat route |
| /inference-privacy, /inference-terms | Pilot data policy and terms |
| /inference-check | Last synthetic startup result, no live traffic data |

The provider feed is free and marked unready until onboarding and capacity
testing. Both public paths require the authenticated ingress to set the
client IP and its provenance. An IP is a peer and may represent several users.
Do not rely on per-user fairness behind a shared proxy. Guardian's Cilium
policy restricts ingress to the root edge's host identities. The HTTPS
bootstrap egress rule applies for the pod lifetime. The launch process has
read-only model storage and no service account token.

Each process admits at most 16 requests and reserves at most 2,048 prompt plus
requested output tokens per fixed minute. One peer can hold one slot, reserve
512 tokens and start four requests per window on each endpoint. Per-request
output is 1–64 tokens. Partial or disconnected requests receive no refund.
A restart resets budgets. This limits inference demand only. Use edge
protection for request volume, and coordinate identities and aggregate
capacity with OpenRouter before enabling router traffic.

## Verification

Run these commands here using Python 3.13 with h11 0.16.0. The separate
weight checker also uses NumPy. Lean uses Std in 4.36.0.

```sh
python3 -B -m unittest
python3 -B verify_policy.py
python3 -B bridge.py
lean -j2 -DwarningAsError=true build/Bridge.lean
```

The translator emits arithmetic from the bytes. Lean checks admission, lane
selection, charges, grants, turn, termination and token accounting. The
translator, host adapters, time, ingress metadata, response delivery and
native engine are trusted. The strict fixture is test-only. The production
init container packs normal.weights and validates the base model digest.
Stock llama.cpp cannot enforce the policy by itself.

The tenant image inventory must include the exact Python runtime from #1697.
Init uses bounded downloads and verifies the archive and checkpoint. A corrupt
model cache is discarded before a retry. Check init logs if either pod fails
to become ready within the ten-minute Flux timeout.

The discovery pod serves the provider catalog and policies even while the
inference pods are unavailable. On startup it polls each public models route
up to 16 times, 45 seconds apart, and submits at most one fixed JSON request
and one fixed stream request per available endpoint. A read of the report
cannot trigger any work. It reports startup observations only. Check the
health routes for current readiness. The probe compares the exact text
`Hello, world!`, finish reason and 27 input / 5 output tokens in both modes.
`probe_unavailable` describes a failed check from inside the cluster. It
does not establish that the public service is down. Only bounded error
categories and HTTP status codes are exposed. Exclude startup checks from energy runs.

To repeat the canary manually run `python3 -B smoke.py` once. This sends two
synthetic requests per endpoint in opposite order, checking JSON, SSE
termination, the known answer, output parity and token accounting.

## Energy and thermal observations

The telemetry listener is bound only to pod loopback. There is no public
metrics route. Use the read persona and the following commands in separate
terminals, then fetch /telemetry on the forwarded ports. Record the pod UID,
node and revision at each measurement boundary.

```sh
kubectl -n tenant-guardian-prod port-forward deployment/coset-serve 19090:9090
kubectl -n tenant-guardian-prod port-forward deployment/coset-baseline 19091:9090
```

The sampler keeps up to 180 completed five-second intervals and expires
observations older than 15 minutes. Each closed interval includes UTC Unix
millisecond boundaries. The snapshot includes its capture timestamp. Compare
wall times against the independent monotonic duration to detect clock steps.
It reads only CPU package energy and
thermal sensors already available to an unprivileged container. Missing,
reset or ambiguous counters give null energy. Never substitute CPU time or
temperature for joules. A separate host meter may be required. Completions
count successful responses, not independently verified tasks.

For an efficiency claim, reserve comparable idle nodes or meter the workloads
independently. Replay the same synthetic trace including prompt lengths, token
limits, concurrency and arrival times. Check each output against an independent
oracle. Count only correct responses, keep the energy of failed attempts, and
report latency and rejection rates alongside verified responses per joule.
Repeat after exchanging the two deployments' node placements through GitOps.
Reject runs with missing intervals, other traffic, restarts, mismatched model
outputs or unaccounted energy. Do not use the shared host counters from
ordinary public traffic to claim a speedup. This controller comparison does
not establish a gain against optimized inference engines.
