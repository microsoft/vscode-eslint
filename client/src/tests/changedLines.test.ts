import * as assert from 'node:assert';
import { it } from 'node:test';
import { changedLines } from '../changedLines';

void it('maps additions across Git hunks to editor lines without selecting context or deletions', async () => {
	const patch = '@@ -1,2 +1,2 @@\n-old\n+new\n context\n@@ -7,0 +8,1 @@\n+last';
	assert.deepStrictEqual([...await changedLines(patch)], [0, 7]);
	assert.strictEqual((await changedLines('@@ -2 +1,0 @@\n-old')).size, 0);
});
