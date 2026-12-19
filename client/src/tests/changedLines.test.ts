import * as assert from 'node:assert';
import { it } from 'node:test';
import { changedLines, ChangedProblemNavigator } from '../changedLines';

void it('maps additions across Git hunks to editor lines without selecting context or deletions', async () => {
	const patch = '@@ -1,2 +1,2 @@\n-old\n+new\n context\n@@ -7,0 +8,1 @@\n+last';
	assert.deepStrictEqual([...await changedLines(patch)], [0, 7]);
	assert.strictEqual((await changedLines('@@ -2 +1,0 @@\n-old')).size, 0);
});

void it('visits co-located problems and resets after cursor or diagnostic changes', () => {
	const navigator = new ChangedProblemNavigator();
	const document = {};
	const start = { line: 1, character: 2 };
	const later = { line: 3, character: 0 };
	const a = { source: 'eslint', range: { start } };
	const b = { source: 'eslint', range: { start } };
	const c = { source: 'eslint', range: { start: later } };
	const lines = new Set([1, 3]);
	const problems = [c, a, b];
	assert.strictEqual(navigator.next(document, problems, lines, start), c);
	assert.strictEqual(navigator.next(document, problems, lines, later), a);
	assert.strictEqual(navigator.next({}, problems, lines, start), c);
	assert.strictEqual(navigator.next(document, problems.slice(), lines, start), b);
	assert.strictEqual(navigator.next(document, problems, lines, start), c);
	assert.strictEqual(navigator.next(document, problems, lines, later), a);
	assert.strictEqual(navigator.next(document, problems, lines, { line: 0, character: 0 }), a);
	assert.strictEqual(navigator.next(document, [a, { ...b }, c], lines, start), c);
	assert.strictEqual(navigator.next(document, [], lines, start), undefined);
});

void it('selects only visible ESLint diagnostics on changed lines', async () => {
	const lines = await changedLines('@@ -1,2 +1,2 @@\n context\n-old\n+new');
	const start = { line: 1, character: 0 };
	const eslint = { source: 'eslint', range: { start } };
	const visible = [
		{ source: 'ts', range: { start } },
		{ range: { start } },
		{ source: 'eslint', range: { start: { line: 0, character: 2 } } },
		eslint
	];
	assert.strictEqual(new ChangedProblemNavigator().next({}, visible, lines, { line: 0, character: 0 }), eslint);
});
