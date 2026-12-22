// Runs one reviewer focus on one pinned PR, outside the App, and prints what it found and how it got there (#88).
// For every case at once, as a Braintrust experiment, see eval-experiment.ts.
// Usage: OPENROUTER_API_KEY=… REVIEW_MODEL=… GITHUB_TOKEN="$(gh auth token)" node scripts/eval-reviewer.ts case.json [--json]
// case.json: { "id"?, "url", "baseSha", "headSha", "title", "body", "focus", "exclude"?: [globs] }. url is file:// or
// https://github.com/…; GITHUB_TOKEN is only needed for the latter. REVIEW_FALLBACK_MODEL is optional, as in the App.
// A missing argument or a bad case or environment throws before the run (see eval-run.ts).
// The run prints a summary: the result, calls, cost and models, and a line per finding. With --json it prints
// { findings | error, score?, transcript, usage } instead, with every model call in the transcript, to pipe into jq.
// A fetching, scoping or reviewer error exits 1.
// A case with "expected" (and optional "acceptableExtras", "forbidden"; see eval-score.ts) is an answer key: the run is
// scored against it in code, the score is printed (and is "score" in the --json output), and a failed score exits 2.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { explain, loadCase, runCase } from './eval-run.ts';
import { score } from './eval-score.ts';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const casePath = args.find((a) => a !== '--json');
if (!casePath) throw new Error('usage: eval-reviewer.ts case.json [--json]');
const { caseId, testCase, key } = loadCase(casePath);

// A fixed directory, so repeat runs reuse the repository copy instead of cloning again.
const r = await runCase(testCase, join(tmpdir(), 'reviewer-eval'));
const scored = key && score(key, r.findings);

if (asJson) {
  const result = r.findings ? { findings: r.findings } : { error: r.error };
  console.log(JSON.stringify({ ...result, score: scored, transcript: r.transcript, usage: r.usage }, null, 2));
} else {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const servedBy = r.usage.models.length ? `, served by ${r.usage.models.join(', ')}` : '';
  const outcome = r.findings ? plural(r.findings.length, 'finding') : 'failed';
  console.log(`${caseId}: ${outcome}, ${plural(r.calls, 'call')}, $${r.usage.cost.toFixed(4)}${servedBy}`);
  const lines = r.findings?.map((f) => `[${f.severity}] ${f.path}:${f.line} ${f.title}`) ?? r.error!.trim().split('\n');
  for (const line of [...lines, ...(scored ? [`score: ${explain(scored)}`] : [])]) console.log(`  ${line}`);
}
process.exitCode = r.error ? 1 : scored?.outcome === 'fail' ? 2 : 0;
