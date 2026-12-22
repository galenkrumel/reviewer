# Eval results of record live in Braintrust

Status: accepted (#132). Supersedes [0004](0004-eval-results-of-record-from-ci-in-phoenix-cloud.md).

Phoenix Cloud, where 0004 recorded the results, has been retired. The rest of 0004 stands: results of record come only from the Eval workflow, and each experiment records its commit, whether the working tree had changes, and the Actions run. Only where they're recorded changes: an experiment in the Braintrust project `reviewer`.

Braintrust's SDK runs the experiment in our own process. `Eval()` calls `runCase` and the code scorers in `eval-score.ts`, then uploads the inputs, outputs, scores and metrics, plus a span for each model call. Model calls go straight to OpenRouter with our key, as they do in the App. Braintrust holds no provider key and isn't in the call path.

## Considered Options

- **Self-host Phoenix, with Postgres.** No code change, but a paid service and a database to run, back up and upgrade, for a tool only the project's developers use. Rejected.
- **Arize AX.** Hosted, but its TypeScript client is REST only, with no runner. Its free plan's 15-day retention doesn't say whether experiments are kept. Rejected.
- **Langfuse Cloud or Comet Opik.** Both have free plans and TypeScript experiment APIs, but their retention windows (30 and 60 days) don't say whether they cover datasets and experiments. Rejected.
- **Commit results to the repository.** Permanent and free, but it means rebuilding the comparison and trace views Braintrust already has. Rejected.

## Consequences

- On the free plan, logs and playground data are kept 14 days. Experiments are kept separately, up to 365 days according to Braintrust's retention docs. The plan includes 1 GB of processed data and 10k scores a month; each run uses two scores per case with expected defects and one per clean control.
- Braintrust scores lie between 0 and 1, so `unreviewed` and `cost` are recorded as metrics, not scores.
- The cases go inline from `cases/` with each run. Git versions them, so there's no separate dataset to keep in step.
- If Braintrust's free plan changes or ends, the cases, scorers and runner are ours. Only the record moves.
- A local run without `BRAINTRUST_API_KEY` records nothing and only prints its result.
- The Eval workflow needs a `BRAINTRUST_API_KEY` secret. The Phoenix variable and key can be deleted.
