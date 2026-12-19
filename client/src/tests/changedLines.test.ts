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
	const a = { range: { start } };
	const b = { range: { start } };
	const c = { range: { start: later } };
	const problems = [a, b, c];
	assert.strictEqual(navigator.next(document, problems, start), c);
	assert.strictEqual(navigator.next(document, problems, later), a);
	assert.strictEqual(navigator.next({}, problems, start), c);
	assert.strictEqual(navigator.next(document, problems.slice(), start), b);
	assert.strictEqual(navigator.next(document, problems, start), c);
	assert.strictEqual(navigator.next(document, problems, later), a);
	assert.strictEqual(navigator.next(document, problems, { line: 0, character: 0 }), a);
	assert.strictEqual(navigator.next(document, [a, { ...b }, c], start), c);
	assert.strictEqual(navigator.next(document, [], start), undefined);
});
