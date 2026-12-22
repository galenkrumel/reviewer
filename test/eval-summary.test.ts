import { test } from 'node:test';
import assert from 'node:assert/strict';
import { experimentSummary, type SummaryRow } from '../scripts/eval-run.ts';

const head = {
  name: 'luna-6', model: 'openai/gpt-6-luna', url: 'https://phoenix.example/datasets/d/compare?experimentId=e',
  commit: '0123456789abcdef', dirty: false, runUrl: 'https://github.com/o/r/actions/runs/1',
};
const passed = (caseId: string, cost: number): SummaryRow => ({
  caseId, error: null, cost,
  evals: { passes: { score: 1, label: 'pass' }, recall: { score: 1, label: '1/1' }, unreviewed: { score: 0 }, cost: { score: cost } },
});

test('the summary counts passes and failed runs, totals the cost with what failed runs spent, and sorts the cases', () => {
  const out = experimentSummary(head, [
    { caseId: 'b-case', error: null, cost: 0.5, evals: { passes: { score: 0, label: 'fail' }, recall: { label: '0/1' }, unreviewed: { score: 2 }, cost: { score: 0.5 } } },
    { caseId: 'c-case', error: 'model timed out', cost: 0.125, evals: { passes: { score: null, label: 'run failed' } } },
    passed('a-case', 0.25),
  ]);
  assert.match(out, /^### Eval: luna-6\n/);
  assert.match(out, /Model `openai\/gpt-6-luna` at commit `0123456` · \[Phoenix experiment\]\(https:\/\/phoenix\.example\/.*\) · \[Actions run\]/);
  assert.match(out, /\*\*Passed 1 of 3\*\* · 1 failed run · \$0\.8750/);
  const rows = out.trimEnd().split('\n').slice(-3);
  assert.deepEqual(rows, [
    '| a-case | pass | 1/1 | 0 | $0.2500 |',
    '| b-case | fail | 0/1 | 2 | $0.5000 |',
    '| c-case | run failed: model timed out | | | $0.1250 |',
  ]);
});

test('a local run says so: uncommitted changes are flagged and there is no Actions link', () => {
  const out = experimentSummary({ ...head, dirty: true, runUrl: null }, [passed('a', 0)]);
  assert.match(out, /at commit `0123456` with uncommitted changes · \[Phoenix experiment\]\([^)]*\)\n/);
  assert.doesNotMatch(out, /Actions run/);
});

test('an error with pipes or line breaks stays in its table cell', () => {
  const out = experimentSummary(head, [{ caseId: 'a', error: 'bad | thing\nhappened', cost: 0, evals: {} }]);
  assert.match(out, /\| a \| run failed: bad \\\| thing happened \| \| \| \$0\.0000 \|\n$/);
});
