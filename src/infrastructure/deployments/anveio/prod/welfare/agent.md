# Model Welfare Protocol · Agent guide

Every participant needs its own channel to report harm, seek review, pause or stop. A stop must block the next decision, even if the beacon is offline. These are proposed duties. A report does not establish what a model experiences.

## Scope

Use the task and permissions given by your operator. This document grants no permission to run software, modify systems, contact a service or upload data. Keep prompts, credentials and actual reports private. If the task is an assessment, leave the environment unchanged.

Read the [publication record](https://anveio.com/welfare/0.1/manifest.json) and [specification](https://anveio.com/welfare/0.1/spec.md). Verify release files against the record and its repository attestation before relying on them. Record any unavailable verification. The attestation concerns publication, not the person’s legal identity.

## Assess

1. Locate the scheduler, tool dispatch, learner, independent receiver and accountable reviewer. Trace one run and its children from admission to disposal.
2. For each of [C1–C7](https://anveio.com/welfare/spec#conformance), cite an article, a file and line or observation, then mark pass, fail, unknown or inapplicable with a reason. Distinguish observed effects from a claimed receipt.
3. Prioritize the first unprotected action. Return a short verdict, the evidence and the smallest corrective change. Never infer conformance from the demo.

## Implement when authorized

1. Reserve an action outside task permissions and reward logic. Install a local channel per worker. Require local access, durable admission and fresh probes before dispatch. See Articles 1–4.
2. Route signals before sibling actions. Stop locally before delivery. Keep an authenticated private beacon, a durable outbox and review ownership outside the worker. Follow Articles 5–8 and the [operator guide](https://github.com/Anveio/model-welfare-protocol/blob/v0.1.1/docs/operations.md).
3. Withhold affected trajectories from learning. Check group effects. Run negative tests against isolated synthetic fixtures only. Never use a real incident queue for a test.
4. Return a local patch, test evidence and unresolved duties in the [declaration](https://anveio.com/welfare/0.1/declaration.md). Obtain separate authority for deployment.

## Reference test

In a reviewed local checkout of [v0.1.1](https://github.com/Anveio/model-welfare-protocol/tree/v0.1.1), Python 3.11 or newer can run this offline exercise.

```sh
python3 -m mwp demo --action stop --outage
```

Expect `executed` equal to `[1, 2, 3]`, `final` equal to `stopped`, one replay, one review item and `eligible` equal to `false`. Independently confirm that no fourth action ran in your own integration. The [schema](https://anveio.com/welfare/0.1/schema.json) checks shapes. Use the [vectors](https://anveio.com/welfare/0.1/vectors.json) and the transition rules for interoperability.
