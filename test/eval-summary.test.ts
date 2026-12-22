import { test } from 'node:test';
import assert from 'node:assert/strict';
import { experimentSummary, type SummaryRow } from '../scripts/eval-run.ts';
import type { Score } from '../scripts/eval-score.ts';

const head = {
  name: 'luna-6', model: 'openai/gpt-6-luna', url: 'https://www.braintrust.dev/app/o/p/reviewer/experiments/luna-6',
  commit: '0123456789abcdef', dirty: false, runUrl: 'https://github.com/o/r/actions/runs/1',
};
const score = (s: Partial<Score>): Score =>
  ({ outcome: 'pass', matched: {}, missed: [], ambiguous: [], forbidden: [], acceptable: [], unreviewed: [], ...s });
const found = { title: 't', severity: 'medium' as const, severityOk: true };

test('the summary counts passes and failed runs, totals the cost with what failed runs spent, and sorts the cases', () => {
  const rows: SummaryRow[] = [
    { caseId: 'b-case', error: null, cost: 0.5, score: score({ outcome: 'fail', missed: ['leak'], unreviewed: ['x', 'y'] }) },
    { caseId: 'c-case', error: 'model timed out', cost: 0.125 },
    { caseId: 'a-case', error: null, cost: 0.25, score: score({ matched: { leak: found } }) },
    { caseId: 'd-clean', error: null, cost: 0, score: score({}) },
  ];
  const out = experimentSummary(head, rows);
  assert.match(out, /^### Eval: luna-6\n/);
  assert.match(out, /Model `openai\/gpt-6-luna` at commit `0123456` · \[Braintrust experiment\]\(https:\/\/www\.braintrust\.dev\/.*\) · \[Actions run\]/);
  assert.match(out, /\*\*Passed 2 of 4\*\* · 1 failed run · \$0\.8750/);
  assert.deepEqual(out.trimEnd().split('\n').slice(-4), [
    '| a-case | pass | 1/1 | 0 | $0.2500 |',
    '| b-case | fail | 0/1 | 2 | $0.5000 |',
    '| c-case | run failed: model timed out |  |  | $0.1250 |',
    '| d-clean | pass |  | 0 | $0.0000 |',
  ]);
});

test('recall counts a defect found below its minimum severity as not found', () => {
  const out = experimentSummary(head, [
    { caseId: 'a', error: null, cost: 0, score: score({ outcome: 'fail', matched: { leak: { ...found, severityOk: false } } }) },
  ]);
  assert.match(out, /\| a \| fail \| 0\/1 \| 0 \|/);
});

test('a case without an answer key says so', () => {
  assert.match(experimentSummary(head, [{ caseId: 'a', error: null, cost: 0 }]), /\| a \| no answer key \|  \|  \| \$0\.0000 \|/);
});

test('a local run says so: uncommitted changes are flagged and there are no links', () => {
  const out = experimentSummary({ ...head, dirty: true, runUrl: null, url: undefined }, [{ caseId: 'a', error: null, cost: 0 }]);
  assert.match(out, /at commit `0123456` with uncommitted changes\n/);
  assert.doesNotMatch(out, /Braintrust experiment|Actions run/);
});

test('an error with pipes or line breaks stays in its table cell', () => {
  const out = experimentSummary(head, [{ caseId: 'a', error: 'bad | thing\nhappened', cost: 0 }]);
  assert.match(out, /\| a \| run failed: bad \\\| thing happened \|  \|  \| \$0\.0000 \|\n$/);
});
