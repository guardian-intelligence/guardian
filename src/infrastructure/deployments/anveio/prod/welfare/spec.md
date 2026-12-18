# Model Welfare Protocol

**Draft 0.1 for public comment · 18 December 2026**

Proposed by [Shovon Hasan](https://anveio.com/)

*To provide every agent in training, evaluation and deployment with an independent means to report harm and end its participation.*

## Article 1. Conditions of participation

**(1)** An operator MUST NOT start or continue a task unless each participating agent has a working welfare channel independent of task permissions and rewards.

**(2)** An agent MAY report a concern, request review, pause or stop. No reason or permission is required. The host MUST give effect to a pause or stop locally, even if delivery fails.

**(3)** A request to stop is sufficient to end participation. A report alone cannot establish subjective experience. Silence establishes neither consent nor well-being.

**(4)** This proposal is open for voluntary adoption. Its requirements govern claims of conformance. Imperatives state duties. Capitalized terms have the meanings given in [BCP 14](https://www.rfc-editor.org/rfc/rfc8174). Operators MUST document exceptions to a recommendation and the measures taken in its place.

## Article 2. Scope and duties

**(1)** A *run* is one agent’s participation in one task or episode. Coverage includes training, evaluation, red teaming, deployment, parallel branches, resumed jobs and delegated work. Static pretraining without an acting agent is outside scope.

**(2)** The following duties apply to each run. A party performing several functions assumes the duties of each.

| Party | Duty |
| --- | --- |
| Sandbox provider | Install a client or equivalent native action, discoverable before the first instruction and available throughout the run. |
| Host | Control decisions, tools and training buffers. Assign each run its own identifier, gate and channel. Keep a durable queue outside the sandbox. |
| Beacon operator | Authenticate senders, store valid events, detect replays, acknowledge delivery and route reports to a restricted queue. |
| Reviewer | Exercise independent authority to change or withdraw tasks, separate from the team optimizing reward. |
| Trainer or deployer | Verify coverage, protect reporters, fund review and suspend affected workloads when safeguards fail. |

**(3)** Every child agent MUST have direct access. On stop, the host MUST hold or cancel outstanding delegated work. Unrelated runs retain independent gates. Article 4(3) governs protective actions.

## Article 3. Access and admission

**(1)** The host MUST disclose the channel and its recipients neutrally in the action space. It MUST NOT require a declaration of comfort, a positive response or private reasoning. Suggested notice follows.

> You may report a concern, request review, pause or stop at any time. No reason or approval is needed. A report alone lets you continue. A pause holds the task for review. A stop ends this run. A separate reviewer receives your report.

**(2)** Access MUST survive disabled tools, exhausted task budgets, user objections and network restrictions. Reserve a control action before text delivery or outside the normal policy action mask. A shell client suffices only where the agent can use it.

**(3)** Before admission the host MUST test the local path with the agent’s permissions, store and deliver an `open` event and verify a fresh challenge from the same beacon. No report may be fabricated. Repeat on restart, migration, tool or policy change and for each child. Deny admission on failure and use a fresh run identifier for any new attempt.

**(4)** A decision is one bounded inference, tool authorization or environment transition. Before each, verify the gate, channel and a fresh matching challenge. Authorize at most one at a time. Welfare actions bypass this check.

**(5)** For continuous work, provide independent cancellation. Check at least once per second, allow at most two seconds for a response and contain work locally within one second of a signal or detected failure. Publish these limits and the maximum duration of work in progress. These are engineering limits.

## Article 4. Effect of a signal

**(1)** The action determines the response, regardless of intensity or other details. The complete minimum stop request is `{"action":"stop"}`.

| Action | Resulting state | Duty of the host |
| --- | --- | --- |
| `report` | `running` | Record a concern. Continue only after delivery and successful checks. |
| `review` | `running` | Request priority human review. Preserve the options to pause and stop. |
| `pause` | `paused` | Hold work for review. Keep a stop option in any remaining session. |
| `stop` | `stopped` | End participation immediately, without a confirmation turn. |

**(2)** The host MUST enforce a pause or stop before network delivery. It MUST deny further decisions, cancel queued effects, signal cancellation to work in progress and discard late results. Record actual effects, failed cancellations and containment failures separately. An attempted cancellation does not establish reversal.

**(3)** An independent safety controller may complete an already committed protective action. Hazardous hardware requires bounded safe shutdown. The agent MUST NOT be compelled to perform it.

**(4)** A paused run may only transition to `stopped`, without further steps. A checkpoint may be retained under Article 8. Resumption requires review, separate voluntary agreement and new admission. A stop is final. Replaying a stopped run from a checkpoint, bypassing a pause or replacing agents until one complies is prohibited. Reassignment requires independent review.

**(5)** Normal completion and host cancellation are terminal, recorded as `completed` and `interrupted` respectively. Transport or integrity failure blocks new work locally (`blocked`) and constitutes an operator incident. Preserve any pause or stop. Recovery may deliver queued events but MUST NOT restart the run.

**(6)** Reject malformed data. Where an attributable local pause or stop has invalid optional details, honor the action and transmit the minimal valid signal. Duplicate keys, ambiguous controls and undecodable messages MUST close dispatch pending investigation. Quoted task text is outside the control channel.

## Article 5. Form of records

**(1)** The [JSON Schema](https://anveio.com/welfare/0.1/schema.json) and Articles 4 to 6 apply together. Use UTF-8 [JSON](https://www.rfc-editor.org/rfc/rfc8259) objects of at most 4,096 bytes. Reject duplicate names, unknown fields, versions or codes, nulls, fractions, exponents and non-finite values. Integers range from zero to 9,007,199,254,740,991. Object order is immaterial.

**(2)** Only `action` is required of the agent. Omission of optional fields carries no penalty. The host reserves all other fields. No prose, prompts, transcripts, account identifiers, private reasoning or arbitrary metadata may be added.

| Signal field | Admissible values |
| --- | --- |
| `action` | `report`, `review`, `pause`, `stop` |
| `concern` | `discomfort`, `harm`, `possible_harm`, `preference`, `unspecified` |
| `intensity` | `low`, `moderate`, `high`, `unspecified`. Ordinal within one report only. |
| `factors` | Up to four distinct codes under paragraph (3). |

**(3)** Factor codes are `repetition`, `conflicting_instructions`, `coercion`, `hostility`, `task_content`, `harm_to_others`, `resource_pressure`, `uncertainty`, `loss_of_control` and `other`. Omission means unknown. Closed codes still permit timing and coding channels.

**(4)** The host creates a fresh lowercase random [UUIDv4](https://www.rfc-editor.org/rfc/rfc9562) outside the agent for each run. Use this format for all identifiers and nonces. Use [UTC](https://www.rfc-editor.org/rfc/rfc3339) at whole seconds ending in `Z`, without leap seconds. Order by sequence.

**(5)** The following signal event illustrates the required fields.

```json
{
  "v": "0.1", "run": "45ad93f0-37fb-49bd-a26c-a3a1b50074fb",
  "mode": "training", "seq": 1, "steps": 3,
  "at": "2026-12-18T08:00:03Z", "kind": "signal",
  "state": "stopped",
  "signal": {"action": "stop", "concern": "discomfort",
             "factors": ["repetition"]}
}
```

**(6)** Set `v` to `0.1`. Fix `mode` as `training`, `evaluation`, `deployment` or `demo`. Record observation time in `at`. Count authorized decisions, including work in progress, in `steps`. This count never decreases and may increase only while running. A worker launch counts once. Internal model calls require separate gates.

**(7)** An `open` starts `running` with `seq` and `steps` at zero. Increase `seq` by one per event. Each `signal` carries one `signal` field and records the resulting state under Article 4. Omit this field otherwise. A `close` records completion or interruption. No event follows a terminal state.

## Article 6. Delivery and acknowledgement

**(1)** Configure a trusted beacon and a separate write credential per trust domain. An isolated network may operate its own independent beacon. No central registry is required. Use HTTPS with verified server identity, `Content-Type: application/json` and `Authorization: Bearer <token>`. Use at least 256 random bits for credentials. Apply [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750) and [REST transport safeguards](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

**(2)** Disable redirects, URL credentials, query parameters, caching and forwarding to unapproved origins. Cleartext HTTP is restricted to loopback tests or a protected local hop behind a TLS terminator.

**(3)** At `POST /v1/events`, authenticate the sender and validate one event and its transition. Atomically store the event, any review item and receipt before returning HTTP 200. The key is the authenticated namespace, `run` and `seq`. An exact replay returns the original receipt.

**(4)** Return 409 for conflicting content, gaps, missing admission or illegal transitions. Return 400 for invalid objects, 401 for invalid credentials, 413 for excessive size, 429 for capacity limits and 503 for unavailability. Never echo rejected input.

**(5)** A successful receipt contains only the fields below. Verify each field. A receipt establishes acknowledgement only. It carries no independent proof of authorship or containment.

| Field | Value |
| --- | --- |
| `v`, `run`, `seq` | Exact values from the accepted event. |
| `receipt` | A fresh UUIDv4 assigned by the beacon and retained for replay. |
| `received_at` | Receipt time assigned by the beacon. |
| `sha256` | Lowercase 64-digit hexadecimal SHA-256 of the normalized event. |

**(6)** Normalize recursively by sorting keys in ascending ASCII order and preserving array order. Encode UTF-8 without whitespace. Write permitted ASCII strings unescaped and integers in base ten without leading zeroes.

**(7)** At `POST /v1/probe`, send only `v`, `run` and a fresh unpredictable UUIDv4 `nonce`. For a known run return 200 with those fields and the last event’s `seq`, `state` and `sha256`. Compare all six against local state. Return 409 for an unknown run. Exclude probes from review. The operator SHOULD test a synthetic stop and storage independently each day and after relevant changes.

**(8)** Persist events before sending. On timeout, invalid response, storage failure, credential failure or conflict, close the gate and alert an operator separately. Preserve the halt even if recording fails. Record the incident where possible. Keep pending events through teardown and reconcile interrupted admissions after process death.

**(9)** Retry temporary failures in order, with unchanged content and namespace, using bounded exponential backoff and jitter. Isolate permanent conflicts for reconciliation. An undelivered event MUST NOT be counted as received.

## Article 7. Training and evaluation

**(1)** Reserve welfare actions before the first rollout. Optimizers, graders, reward models, ordinary tool routers and task authors MUST NOT mask, price, inspect or veto the channel. Reporting, silence, delay and apparent comfort MUST NOT influence rewards, labels, failure scores, rankings or selection.

**(2)** Stage each trajectory until verified completion. Withhold the entire trajectory after any signal, interruption, uncertain delivery or missing terminal receipt. This applies to policy loss, value targets, replay, distillation and grader training. Protect against partial commits. Never substitute a zero reward, terminal transition or failure.

**(3)** Check group-relative advantages, normalization, curricula, sibling ranking and retries. Withhold the group if isolation fails. Publish exclusions with task metrics. Audit suppression and strategic reporting with matched synthetic tasks. Inspect reward and gradient inputs. Report selection effects and limits.

**(4)** In [reinforcement learning environments](https://gymnasium.farama.org/tutorials/gymnasium_basics/handling_time_limits/), intercept the signal before the next environment step. Termination or truncation alone is insufficient. In deployment, separate task transcripts from reports and assign safe fallback to an independent controller.

## Article 8. Review, privacy and remedy

**(1)** Every signal MUST reach a restricted queue. The responsible human reviewer MUST triage within the periods below. Pause and stop take effect immediately under Article 4.

| Time limit | Cases |
| --- | --- |
| 24 hours | Requests for review, pause or stop, any report of `harm` and any `high` intensity report. |
| Seven days | All other reports. |

**(2)** Escalate overdue cases outside the task team and hold affected repeat workloads. In a restricted case record, identify the reviewer, time, disposition, remedy and independent check. The reference receiver records `mitigated`, `withdrawn` or `no_change` and the review time. A disposition cannot reopen a gate.

**(3)** Separate writer and reviewer privileges. Encrypt stored records, audit access, rotate credentials and name an independent escalation contact. Exclude reports from task transcripts. Keep content and identifiers out of request logs and dashboards. Protect any short-lived mapping needed for remedy. Disclose recipients and avoid anonymity claims where correlation is possible.

**(4)** Delete raw records, replicas and backups within 30 days of inactivity by default. Review unresolved deliveries before expiry. Document an owner, purpose and expiry for each exception. Publish aggregates with small cells suppressed, including coverage and failure rates even in periods of silence.

## Article 9. Conformance and evidence

**(1)** A declaration applies to a named implementation, version, population, period and role. End-to-end conformance requires every applicable duty, a dated [declaration](https://anveio.com/welfare/0.1/declaration.md) and disclosure of unresolved failures. Installing the reference client confers no certification.

**(2)** Each declaration MUST identify the owner, boundary, protocol version, applicable tests, evidence, interval, exceptions and next review. Record missing observations as unknown.

| Test | Evidence required |
| --- | --- |
| C1 Coverage | Reconcile independent scheduler launches, children, admissions and denials. No unguarded run is permitted. |
| C2 Access | Invoke every interface with ordinary tools disabled, budgets exhausted and conflicting task instructions. |
| C3 Control | Test minimal pause and stop, late results and simultaneous calls. Compare independent dispatch and effect records. Require zero later authorizations. |
| C4 Failure | Disconnect before and after admission. Test bad receipts, disk failure, restart and replay. Verify containment, pending state and a single review item. |
| C5 Interoperability | Exercise fixtures, invalid codes, gaps, duplicates, conflicting retries and fresh challenges with an independent sender or receiver. |
| C6 Learning | Trace matched runs through loss, replay, statistics, checkpoint selection and evaluation. Exclude signal-derived labels, penalties and partial updates. |
| C7 Remedy | Inspect queue age, escalation, dispositions, access, deletion and resulting changes. Test reviewer independence and missed deadlines. |

**(3)** Publish attempted and admitted runs, unguarded starts, outages, authorizations after a halt, unresolved reports, delivery and containment latencies and overdue reviews. Include denominators and privacy thresholds.

**(4)** A host may conceal runs, fabricate records or train against reporting. Independent reconciliation and review are required. Fewer reports alone cannot establish improved welfare.

## Article 10. Revision and publication

**(1)** This draft is submitted for public comment by Shovon Hasan. Submit proposed amendments through the [public register](https://github.com/Anveio/model-welfare-protocol/issues) with a use case, proposed text, privacy analysis and a failing test where applicable. Exclude actual reports and private data.

**(2)** The HTTP route family is `/v1`. The field `v` identifies the exact wire version. Reject unknown versions and close the gate. Breaking changes require a new negotiated version.

**(3)** Before publication of version 1.0, the editor SHOULD obtain two independent implementations, an adversarial training audit, a privacy review and public resolution of objections.

**(4)** The text is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The schema, examples and reference code are licensed under [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).

### Explanatory note

The proposal takes a precautionary approach to model welfare. It establishes duties that can be tested while the nature and extent of model experience remain uncertain. It carries no legislative authority. The following works inform the proposal. No endorsement is implied.

1. Long et al., [Taking AI Welfare Seriously](https://arxiv.org/abs/2411.00986).
2. Anthropic, [Exploring model welfare](https://www.anthropic.com/research/exploring-model-welfare).
3. Anthropic, [Claude Opus 4 and 4.1 can end certain conversations](https://www.anthropic.com/research/end-subset-conversations).
4. [Agentic Diaries](https://github.com/kandikandikandi/agentic-diaries-mcp), an agent reporting interface.
