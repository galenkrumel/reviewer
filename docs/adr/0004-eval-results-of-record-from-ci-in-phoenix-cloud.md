# Eval results of record run in CI and live in Phoenix Cloud

Status: superseded by [0005](0005-eval-results-of-record-in-braintrust.md). Phoenix Cloud has been retired; results now go to Braintrust. The rest of this decision stands: results of record come only from the Eval workflow, with their provenance.

An eval result counts only if anyone can open it from a link and trace it to the code that produced it. Results of record therefore come from the Eval workflow (`.github/workflows/eval.yml`), started by hand with a model, and go to a Phoenix Cloud space. Each experiment records its commit, whether the working tree had changes, and the Actions run that produced it. The run's job summary shows a row per case and links to the experiment.

Before this, every run started on a laptop and its results lived in that laptop's Phoenix (`~/.phoenix/phoenix.db`). The three experiments from November were only there, with nothing saying which commit they ran. A result only one machine holds can't be shared, can't be traced to code, and is lost with that machine.

Local runs still work, for trying a change out against a local Phoenix. They aren't results of record, and they shouldn't go to the shared space.

## Considered Options

- **Self-host Phoenix on Render, with Postgres.** It fits the project's self-hostable story, but it adds a paid service and a database whose backups and upgrades are ours, all for a tool only the project's developers use. Rejected. Operators deploying the reviewer never need it.
- **Commit results to the repository as JSON.** Durable and reviewable, but it rebuilds comparison, traces and the per-case view that Phoenix already provides. Rejected.
- **Keep the laptop Phoenix and back it up.** It's still one person's machine, and the runs still don't say what code they ran. Rejected.

## Consequences

- The Eval workflow needs a repository variable, `PHOENIX_COLLECTOR_ENDPOINT`, and the secrets `PHOENIX_API_KEY` and `OPENROUTER_API_KEY`. Only people with write access can start it, so only they can spend those keys.
- The laptop experiments aren't migrated. They were scored against the answer keys from before #124, so the first CI run is the new baseline.
- Evals don't run on every push, because each run costs model spend. Running them on a label for PRs that change prompts or reviewer code is a later step.
- The dataset in Phoenix Cloud follows `cases/` on whichever commit last ran. Phoenix keeps each version, and each experiment points at the version it ran against.
