# reviewer

`reviewer` is a self-hosted GitHub App that reviews your pull requests and posts its findings as review comments.
It only reads the code changes. It never runs your code, pushes commits, or merges.

## Tell me more ...

### The problem

Over the last few months I've worked on any number of early prototypes of product concepts. Naturally, I lean heavily on my coding agent to do the grunt work, but since these are explorations of new ideas they never really justify getting my full attention for an in-depth code review. I do know, however, how quickly a new project can turn into unmaintainable legacy code and I want to avoid running into that problem. This brought me to creating a small swarm of agentic reviewers that perform an adversarial inspection of all of my PRs. I pretty quickly saw how many bugs, performance problems, and document creep issues were being caught, and made the decision to run _everything_ through `reviewer`.

## What does it do?

Each review spawns a few focused AI reviewers: *Correctness*, *Security* and *Documentation* (docs the change made
false) always, plus *Architecture*, *Performance* or *Conciseness* when the change calls for them. When you push new
commits, it reviews again and checks whether its earlier comments were addressed. It never approves a PR unless you
turn that on with [`APPROVE_WHEN_CLEAN`](#deployment-config-env-vars).

The reviewers will sometimes disagree with you or your coding agent. That's ok! Remember, as the person responsible for these agents, you're responsible for their output. They can fight it out, but you'll want to be ready to break ties where necessary.

## How does it work?

`reviewer` picks up where your coding agent leaves off. As soon as your coding agent (or you, if you prefer) publishes a new PR, the following chain of events happens:
1. GitHub triggers a webhook to `reviewer`, enqueueing the review job.
2. `reviewer` picks up the job and fetches the changes to its persistent disk.
3. `reviewer`'s `orchestrator` agent inspects the PR title, description, and list of modified files.
4. For code changes, `correctness`, `security`, and `documentation` agents always run. On top of those, `orchestrator` uses its discretion to pick any other specialists the change calls for.
5. After all the agents are done, `reviewer` posts the review, opening a comment thread for each finding worth raising.
6. When new changes are pushed to the PR, the cycle repeats: the agents review what's new, and a `verifier` agent checks whether the earlier comments were addressed, resolving the ones that were.
7. The cycle continues until every comment has been fixed or waived by a person, at which point `reviewer` can approve the PR (if you've turned that on).

![Diagram: a code author creates a PR on GitHub, GitHub notifies reviewer, and reviewer pulls the latest changes to disk, its orchestrator picks the review agents, and reviewer posts their reviews back to GitHub](docs/how-it-works.png)

## Get your first review

You'll need:

- A **GitHub** account (user or organization) that owns the repositories you want reviewed
- An **OpenRouter** API key from [openrouter.ai](https://openrouter.ai). Model usage is billed there
- A **Render** account on a paid plan, because the service needs a persistent disk (a `starter` instance is enough)

There are three steps: create a GitHub App, deploy on Render, then point the App at the service.

### 1. Create a GitHub App

On the account that owns the repositories, go to **Settings → Developer settings → GitHub Apps → New GitHub App**.

- **Webhook URL:** enter a placeholder like `https://example.com/` for now. You'll replace it in step 3.
- **Webhook secret:** a long random string, e.g. from `openssl rand -hex 32`. Save it for step 2.
- **Repository permissions:** set exactly these four and leave everything else at **No access**:

  | Permission | Access | Used for |
  |---|---|---|
  | Contents | Read-only | fetching the PR's commits |
  | Pull requests | Read and write | reading the PR and posting the review |
  | Issues | Read-only | receiving `Retry` comments on a PR's conversation |
  | Metadata | Read-only | required for every App |

- **Subscribe to events:** **Pull request**, **Pull request review thread**, **Pull request review comment** and **Issue comment**. The two review ones let a maintainer waive a finding and have the App's approval follow within seconds, in either of two ways: resolve the App's thread, or reply on it with a comment starting `Waive: <reason>`, which keeps the reason in the PR's record. Issue comment lets a maintainer comment `Retry` on the PR when a reviewer failed (see [Operating](#operating)).
- **Where can this GitHub App be installed:** only on this account.

Create the App, then:

1. Note its **App ID**.
2. Generate a **private key**. A `.pem` file downloads.
3. Click **Install App** and choose the repositories to review.

### 2. Deploy on Render

1. Fork this repository if you don't own it. Render can only deploy from repositories your account can access.
2. In Render, choose **New → Blueprint** and select your copy. Render reads `render.yaml` from it.
3. Fill in the values it asks for:

   | Variable | What to enter |
   |---|---|
   | `GITHUB_APP_ID` | The App ID from step 1 |
   | `GITHUB_PRIVATE_KEY` | The full contents of the `.pem` file |
   | `GITHUB_WEBHOOK_SECRET` | The webhook secret from step 1 |
   | `OPENROUTER_API_KEY` | Your OpenRouter key |
   | `REPO_ALLOWLIST` | The repositories to review, comma-separated, e.g. `your-org/api,your-org/web` |
   | `REVIEW_MODEL` | An OpenRouter model ID that supports tool use |

Only repositories in `REPO_ALLOWLIST` are reviewed. Installing the App on a repository isn't enough on its own.

If the deploy fails with an error naming a model, OpenRouter doesn't list that model ID or the model doesn't support
tool use. Pick a different one.

### 3. Point the App at the service

Once the service is live, copy its URL from the Render dashboard (e.g. `https://reviewer.onrender.com`). Paste it into
the App's **Webhook URL** in place of the placeholder.

### Check that it works

Open a pull request that:

- isn't a draft,
- is in a repository listed in `REPO_ALLOWLIST`,
- is by the repository's owner, an organization member or a collaborator. PRs from anyone else are reviewed only once
  you add the `ai-review` label.

A review should appear within a few minutes. If the reviewers find nothing, its summary says "no issues to comment on".
Nothing showing up? See [Troubleshooting](#troubleshooting).

## Troubleshooting

Open the service's logs in Render. Every webhook GitHub sends logs a `delivery` line, and every review logs a
`run finished` line.

- **No `delivery` lines:** GitHub isn't reaching the service. Check the App's webhook URL, and look at
  **Advanced → Recent Deliveries** in the App settings. You can redeliver a failed event from there. The service
  also asks GitHub to redeliver the events it never answered in the last 6 hours, a minute after it starts and every
  15 minutes after that, so a push made during a deploy or crash can still be reviewed (unless the PR is at its run
  cap). It gives up on an event after 3 attempts.
- **`delivery` with status 401:** `GITHUB_WEBHOOK_SECRET` doesn't match the App's webhook secret.
- **`delivery` but no review:** the line's `reason` says why it was skipped, e.g. the repository isn't in
  `REPO_ALLOWLIST`, the PR is a draft, or the author is outside and the PR lacks the label.
- **`run finished` with an `error`:** the error names the step that failed. See [Operating](#operating).

## Local development

Requires Node ≥ 22.18 and `git` on your `PATH`. The one direct npm runtime dependency is `tar` (node-tar, which npm
itself extracts packages with), along with the packages it depends on; the rest of what `npm install` adds is for type checking.

```sh
npm install
npm test
npm run typecheck
```

To run the service locally, set the six variables from step 2, then run `npm start`. You can keep them in a `.env` file
and run `node --env-file=.env src/main.ts` instead. Data goes to `./data` unless you set `DATA_DIR`. GitHub needs a
public URL to send webhooks to, so expose the local port through a tunnel.

Hosting somewhere other than Render works too: any host that runs `npm start` on Node ≥ 22.18 with `git` installed and
a persistent `DATA_DIR`. Run one instance only, because the job queue lives in that instance's SQLite database.

---

Everything below is reference material.

## Deployment config (env vars)

Required:

| Variable | Meaning |
|---|---|
| `GITHUB_APP_ID` | GitHub App ID |
| `GITHUB_PRIVATE_KEY` | App private key (PEM; `\n` escapes allowed) |
| `GITHUB_WEBHOOK_SECRET` | Webhook secret; deliveries without a valid signature are rejected |
| `REPO_ALLOWLIST` | Comma-separated `owner/repo` list; nothing else is reviewed |
| `OPENROUTER_API_KEY` | OpenRouter key |
| `REVIEW_MODEL` | Default OpenRouter model ID for every agent |

Optional:

| Variable | Default | Meaning |
|---|---|---|
| `REVIEW_FALLBACK_MODEL` | none | Default fallback model, passed in OpenRouter's `models` array |
| `<AGENT>_MODEL`, `<AGENT>_FALLBACK_MODEL` | `REVIEW_MODEL`, `REVIEW_FALLBACK_MODEL` | Per-agent overrides; `<AGENT>` is `ORCHESTRATOR`, `VERIFIER`, `CORRECTNESS`, `SECURITY`, `PERFORMANCE`, `ARCHITECTURE`, `CONCISENESS` or `DOCUMENTATION`. Startup fails if any configured model lacks tool support on OpenRouter |
| `<AGENT>_MAX_TURNS` | `20` | Model calls per reviewer or verifier invocation; over it, the agent fails |
| `<AGENT>_MAX_TOKENS` | `2000000` | Input plus output tokens per invocation, summed over its calls; each call resends the whole conversation, so this grows with every turn. Over it, the agent fails |
| `MAX_REVIEWERS` | `4` | Reviewer cap per run, at least 3 (correctness, security and documentation always run on code changes). Startup fails below 3 |
| `REVIEW_OUTSIDE_PRS` | `label` | PRs from authors other than OWNER/MEMBER/COLLABORATOR: `label` (only while labelled), `always`, `never` |
| `REVIEW_LABEL` | `ai-review` | Label that opts a PR in and triggers a (re-)review |
| `RUN_CAP` | `10` | Max runs per PR per rolling 24 hours; further events are recorded as `skipped` |
| `MIN_SEVERITY` | `medium` | Findings below this severity (`low`, `medium`, `high`, `critical`) are not posted |
| `MIN_CONFIDENCE` | `0.7` | Findings below this confidence (0 to 1) are not posted |
| `MAX_COMMENTS` | `10` | Comments per review (inline or file-level), highest severity × confidence first |
| `MAX_REVIEWABLE_LINES` | `800` | Above this many reviewable changed lines the summary recommends a split |
| `REVIEW_TOKEN_BUDGET` | `50000` | Estimated diff tokens given to reviewers; files past it are skipped and listed |
| `WORKER_CONCURRENCY` | `2` | Jobs reviewed at once |
| `RETENTION_DAYS` | `90` | Finished run records older than this are deleted, at startup and daily |
| `REGISTRY_FETCH_PACKAGES` | `20` | Changed packages whose published tarballs the dependency check fetches per run; the rest are not inspected and block approval |
| `REGISTRY_FETCH_BYTES` | `5242880` | Tarball bytes the dependency check downloads per run (5 MiB) |
| `REGISTRY_FETCH_SECONDS` | `120` | Seconds the dependency check spends fetching tarballs per run, all fetches together |
| `APPROVE_WHEN_CLEAN` | `false` | `true` approves the PR when every finding a run reports is below the publish threshold or already waived, every reviewer finished, nothing went unreviewed, and every thread the App started is verified fixed or disproved, or waived by a maintainer (the App tries to resolve threads it verifies; GitHub may refuse, and the threads stay visibly open). Otherwise every run posts a review whose **Not approved:** line names what blocks it. See the note below |
| `ADMIN_PASSWORD` | unset | Turns on the read-only dashboard of PRs and their runs at `/admin` (HTTP Basic auth, any username, this password). Unset, `/admin` is 404. Run records quote PR code, so use a long random value |
| `DATA_DIR` | `./data` | Persistent volume for SQLite and bare clones |
| `PORT` | `3000` | HTTP port; Render sets it |

**About `APPROVE_WHEN_CLEAN`:** the approval is a model's judgment over content the PR author controls. A maintainer (owner, member or collaborator, the PR's author included) can waive any finding by resolving its thread or replying `Waive:`, and the verifier, which resolves threads it judges fixed, reads the author's replies. Treat it as a signal, never as the review that branch protection requires: keep a human approval required, and turn on "Dismiss stale pull request approvals when new commits are pushed".

When a later run doesn't approve, the App dismisses its own earlier approval. On a branch without protection, GitHub accepts the dismissal with the App's permissions from step 1. A protected branch is untested. "Restrict who can dismiss pull request reviews" exists only on organization repositories, and there it may refuse the dismissal unless the App is on that allowlist; if it does, the App's review says the earlier approval could not be dismissed. "Dismiss stale pull request approvals when new commits are pushed" covers the common case on its own: a push clears the approval before the App's next run.

## Per-repo config (`.github/ai-review.yml`)

Read from the PR's **base** SHA only, so a PR that edits it doesn't change its own review. It can only tighten the deployment's settings. Anything invalid, loosening or unknown (models, budgets, credentials, author gating) is ignored, and a warning goes in the run record.

```yaml
disable_focuses: [performance, documentation]  # correctness and security can't be disabled
exclude:                                     # added to the built-in exclusions; globs match the full path
  - "legacy/"                                # a trailing slash means the whole directory
path_hints:                                  # glob: note, given to the orchestrator for matching changed paths
  "src/billing/**": money handling, check rounding
thresholds:                                  # can only be raised
  severity: high
  confidence: 0.8
max_reviewers: 3                             # caps can only be lowered (max_reviewers at least 3)
max_comments: 5
max_reviewable_lines: 400
```

The parser accepts a strict YAML subset: top-level `key: value`, flow lists `[a, b]` (no commas inside items), and one level of `- item` lists (indented or not) or indented `key: value` maps, with quotes and `#` comments. Anything else makes the file malformed, and then it is ignored entirely.

## Operating

- **Dashboard:** set [`ADMIN_PASSWORD`](#deployment-config-env-vars) to get a read-only view at `/admin` of every PR
  with its latest run, verdict, run count and cost.

  ![Dashboard listing PRs with their latest run, verdict, last activity, run count and cost](docs/dashboard.png)

- **Logs** go to stdout, one JSON object per line: `level` (`info`, `warn` or `error`) and `msg`.
  - Every webhook delivery logs `delivery` with `event`, the HTTP `status` returned, and a `reason` if it was not queued.
    A `warn` with status 401 means the signature didn't match: `GITHUB_WEBHOOK_SECRET` differs from the App's secret.
    No `delivery` lines at all means GitHub isn't reaching the service: check the App's webhook URL and its
    **Advanced → Recent Deliveries**.
  - Each event the service asks GitHub to send again logs `redelivered` with its `delivery` GUID, `event`, the `status`
    it failed with (0: no answer) and `at`; a refused ask logs `redelivery failed`. A delivery whose GUID already
    started a run, or a `pull_request` delivery whose body did (a captured one replayed under a new GUID), logs
    `delivery` with the reason `delivery already received` and starts no other.
  - Every run logs `run finished` with `run`, `repo`, `pr`, `status`, `reviewId`, `error` and `cost` (USD).
  - Failures also carry `step`, `run`, `repo`, `pr` and `error`. `step` is one of:
  - `fetch`: the git fetch of the PR's commits;
  - `orchestrator`: focus selection, after which the fixed fallback is used;
  - `reviewer`: a focus reviewer's model call or budget;
  - `validation`: a reviewer's report that failed the schema check;
  - `verifier`: re-checking the App's open threads, after which they all count as open;
  - `threads`: reading, answering or resolving the App's threads;
  - `publish`: posting the review;
  - `run`: anything else, such as a token mint or PR lookup.

  `warn` means the step is being retried or fell back, and `error` means it gave up. Logs never contain credentials.
- **Retries:** fetch and publish are tried four times, with 2 s, 8 s and 32 s backoff. Before each publish attempt the
  service looks for its own review marker on the PR, so a post that actually went through is never repeated. A
  reviewer is retried once, and if it still fails, its focus is marked failed and the other reviewers' findings are
  still posted. To finish that review (after an OpenRouter outage, or once credits are topped up), a maintainer
  comments `Retry` on the PR: only the focuses that failed in its latest full review (not a re-decision) run again, the others' findings are
  reused, and the App decides and posts as usual. A `Retry` when nothing failed is recorded as a skipped run and posts nothing, and one while a review is still running is ignored. A run that failed
  outright (e.g. its review couldn't be posted) is run afresh, picking its reviewers as any review does.
- **Run records** are in `$DATA_DIR/reviewer.db`, table `runs`. A failed run has status `failed` and an `error`
  prefixed with its step, e.g. `fetch: …`. Per-focus status, per-agent model, tokens and cost, and every finding's
  validation outcome are in the `focuses`, `invocations` and `findings` tables.
- **Restarts** are safe: jobs left `running` are re-queued, and the review marker prevents double-posting.
- **Disk:** the clone cache is blobless and grows with the reviewed repositories. To reclaim space, stop the service and
  delete `$DATA_DIR/repos`, which is re-fetched on demand.

## Evals
>
`reviewer` is measured against a fixed set of past pull requests in cases/: 14 real PRs, 10 with known defects (correctness, security, architecture, performance) and 4 clean controls. Each case carries an answer key — the defects anchored to file and line, a minimum severity, and which extra findings are acceptable or forbidden.
>
Scoring is done in code (scripts/eval-score.ts), not by an LLM judge: pass rate, defect recall, noise on the clean controls, and cost per run. Runs are recorded as Arize Phoenix experiments (scripts/eval-experiment.ts) so models and prompt changes can be compared side by side before they ship.
>
