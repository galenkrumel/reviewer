// Runs every case in cases/ as one Braintrust experiment in the project "reviewer", so a model or prompt change is one
// experiment, and two experiments compare side by side case by case.
// Usage: OPENROUTER_API_KEY=… REVIEW_MODEL=… GITHUB_TOKEN="$(gh auth token)" [BRAINTRUST_API_KEY=…] [EVAL_TRIALS=n] \
//   node scripts/eval-experiment.ts [name]
// name defaults to REVIEW_MODEL. EVAL_TRIALS (default 1) runs each case that many times. Without BRAINTRUST_API_KEY
// nothing is sent: the run happens locally and only prints its result.
// Experiments of record run in CI, from .github/workflows/eval.yml (docs/adr/0005).
// Each case runs as in eval-reviewer.ts (see eval-run.ts), five at a time, with a span per model call. The task and
// scorers run here; Braintrust only records them. Model calls go to OpenRouter as in the App. Scores, in code alone:
//   passes      1 or 0: every expected defect found at its minimum severity, and nothing forbidden (eval-score.ts)
//   recall      the share of expected defects found at their minimum severity; none on a case expecting nothing
// and, as metrics, since Braintrust scores lie between 0 and 1:
//   unreviewed  how many findings match neither a defect nor a ruled extra, so a human still has to look at them
//   cost        what OpenRouter billed, in USD
// A run whose fetching, scoping or reviewer failed shows as an error, unscored, with what it cost so far.
// The experiment's metadata records where it came from: the commit, whether the working tree had changes, and the
// Actions run (null outside CI). At the end a table of every case's result is printed, and also appended to the job
// summary when GITHUB_STEP_SUMMARY is set. Any failed run makes the script exit 1, once everything is recorded.
import { Eval } from 'braintrust';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Finding } from '../src/store.ts';
import {
  checkKeyEndpoints, experimentSummary, explain, fellBack, loadCase, recall, reviewModel, runCase, type EvalCase, type Provenance, type SummaryRow,
} from './eval-run.ts';
import { score, type AnswerKey } from './eval-score.ts';

const PROJECT = 'reviewer';
const CASES = join(import.meta.dirname, '..', 'cases');

const model = reviewModel();
// || rather than ??: the eval workflow passes an empty name and trial count when none was given.
const experimentName = process.argv[2] || model;
const trials = Number(process.env.EVAL_TRIALS || 1);
if (!Number.isInteger(trials) || trials < 1 || trials > 10) throw new Error('EVAL_TRIALS must be a whole number from 1 to 10');
const send = Boolean(process.env.BRAINTRUST_API_KEY);
// The SDK sends BRAINTRUST_API_KEY to the app url to log in and to the api url with every upload.
if (send) checkKeyEndpoints(process.env, ['BRAINTRUST_APP_URL', 'BRAINTRUST_API_URL']);

const git = (...args: string[]) => execFileSync('git', args, { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_STEP_SUMMARY } = process.env;
const provenance: Provenance = {
  commit: git('rev-parse', 'HEAD'),
  dirty: git('status', '--porcelain') !== '',
  runUrl: GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : null,
};

const cases = readdirSync(CASES).filter((f) => f.endsWith('.json')).sort().map((f) => loadCase(join(CASES, f)));
const byId = new Map(cases.map((c) => [c.caseId, c]));
if (byId.size < cases.length) {
  const dup = cases.find((c, i) => cases.findIndex((d) => d.caseId === c.caseId) !== i)!;
  throw new Error(`two cases have the id ${dup.caseId}`);
}

type Input = { case: string } & Omit<EvalCase, keyof AnswerKey>;
interface Output { findings: Finding[]; calls: number; cost: number; servedModels: string[]; fellBack: boolean }

// Every run's own record, for the summary: kept here rather than read back, so a local run summarizes the same way.
const rows: SummaryRow[] = [];

// null, not undefined, for a case without an answer key: Braintrust's types read undefined as "no expected output".
const result = await Eval<Input, Output, AnswerKey | null, { case: string; focus: string }>(PROJECT, {
  experimentName,
  metadata: { model, fallbackModel: process.env.REVIEW_FALLBACK_MODEL || null, trials, ...provenance },
  trialCount: trials,
  maxConcurrency: 5,
  data: cases.map(({ caseId, testCase, key }) => {
    const { expected, acceptableExtras, forbidden, ...rest } = testCase;
    return { input: { case: caseId, ...rest }, expected: key ?? null, metadata: { case: caseId, focus: testCase.focus } };
  }),
  task: async (input, hooks) => {
    // The local case, not the input as Braintrust handed it back: its id becomes a directory, so only checked ids.
    const local = byId.get(input.case);
    if (!local) throw new Error(`no case in cases/ for ${JSON.stringify(input.case)}`);
    // A directory per case and trial: runs go five at a time, and concurrent fetches into one repository copy collide.
    const run = await runCase(local.testCase, join(tmpdir(), 'reviewer-eval', `${local.caseId}-${hooks.trialIndex}`), (c) => {
      const span = hooks.span.startSpan({
        name: 'chat', type: 'llm', startTime: c.start / 1000,
        event: {
          input: c.messages, output: c.reply, metadata: { model: c.model, ...(c.error ? { error: c.error } : {}) },
          metrics: { prompt_tokens: c.inputTokens, completion_tokens: c.outputTokens, cost: c.cost },
        },
      });
      span.end({ endTime: c.end / 1000 });
    });
    const s = run.findings && local.key ? score(local.key, run.findings) : undefined;
    const servedModels = run.usage.models;
    hooks.span.log({
      metadata: { calls: run.calls, servedModels, fellBack: fellBack(model, servedModels) },
      metrics: { cost: run.usage.cost, ...(s ? { unreviewed: s.unreviewed.length } : {}) },
    });
    rows.push({
      caseId: trials > 1 ? `${local.caseId} #${hooks.trialIndex + 1}` : local.caseId,
      error: run.findings ? null : run.error ?? 'failed', cost: run.usage.cost, score: s,
    });
    // Thrown, so the run is recorded as an error; what it cost so far is in its metrics and the summary.
    if (!run.findings) throw new Error(`${run.error} (after ${run.calls} calls, $${run.usage.cost.toFixed(4)})`);
    return { findings: run.findings, calls: run.calls, cost: run.usage.cost, servedModels, fellBack: fellBack(model, servedModels) };
  },
  scores: [
    ({ output, expected }) => {
      if (!expected) return null;
      const s = score(expected, output.findings);
      return { name: 'passes', score: Number(s.outcome === 'pass'), metadata: { explanation: explain(s) } };
    },
    ({ output, expected }) => {
      if (!expected?.expected.length) return null;
      const { found, of } = recall(score(expected, output.findings));
      return { name: 'recall', score: found / of, metadata: { found, of } };
    },
  ],
}, { noSendLogs: !send });

const summary = experimentSummary({ name: experimentName, model, ...provenance, url: result.summary.experimentUrl }, rows);
console.log(send ? summary : `${summary}\nBRAINTRUST_API_KEY is not set, so nothing was sent to Braintrust.\n`);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary);
// A failed run says nothing about the reviewer, so it fails the job; a low pass rate is a result, not a failure.
if (rows.some((r) => r.error)) process.exitCode = 1;
