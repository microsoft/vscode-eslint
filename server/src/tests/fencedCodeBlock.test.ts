/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as assert from 'node:assert';
import { describe, it } from 'node:test';

import { isInsideFencedCodeBlock } from '../fencedCodeBlock';

void describe('isInsideFencedCodeBlock', () => {
	const document = [
		'```',          // 0
		'const a = 1;', // 1
		'```',          // 2
		'text',         // 3
		'```js',        // 4
		'b();',         // 5
		'```'           // 6
	];

	void it('returns true for code lines inside a fenced block', () => {
		assert.strictEqual(isInsideFencedCodeBlock(document, 1), true);
		assert.strictEqual(isInsideFencedCodeBlock(document, 5), true);
	});

	void it('returns false for text between blocks', () => {
		assert.strictEqual(isInsideFencedCodeBlock(document, 3), false);
	});

	void it('returns false for the fence lines themselves', () => {
		assert.strictEqual(isInsideFencedCodeBlock(document, 0), false);
		assert.strictEqual(isInsideFencedCodeBlock(document, 2), false);
		assert.strictEqual(isInsideFencedCodeBlock(document, 4), false);
		assert.strictEqual(isInsideFencedCodeBlock(document, 6), false);
	});

	void it('recognizes tilde fences', () => {
		assert.strictEqual(isInsideFencedCodeBlock(['~~~', 'a();', '~~~', 'text'], 1), true);
		assert.strictEqual(isInsideFencedCodeBlock(['~~~', 'a();', '~~~', 'text'], 3), false);
	});

	void it('only closes a block with the same marker', () => {
		const lines = ['~~~', 'a();', '```', 'b();', '~~~'];
		assert.strictEqual(isInsideFencedCodeBlock(lines, 2), true);
		assert.strictEqual(isInsideFencedCodeBlock(lines, 3), true);
	});

	void it('does not close a block with a shorter fence', () => {
		const lines = ['````', 'a();', '```', 'b();', '````'];
		assert.strictEqual(isInsideFencedCodeBlock(lines, 2), true);
		assert.strictEqual(isInsideFencedCodeBlock(lines, 3), true);
	});

	void it('treats a long backtick run as a fence', () => {
		const opensLong = ['``````', '```', 'a();', '``````', 'text'];
		assert.strictEqual(isInsideFencedCodeBlock(opensLong, 1), true);
		assert.strictEqual(isInsideFencedCodeBlock(opensLong, 2), true);
		assert.strictEqual(isInsideFencedCodeBlock(opensLong, 4), false);

		const closesLonger = ['```', 'a();', '``````', 'text'];
		assert.strictEqual(isInsideFencedCodeBlock(closesLonger, 2), false);
		assert.strictEqual(isInsideFencedCodeBlock(closesLonger, 3), false);
	});

	void it('does not close a block with a fence that has an info string', () => {
		assert.strictEqual(isInsideFencedCodeBlock(['```js', 'a();', '``` js', 'b();'], 3), true);
	});

	void it('recognizes indented fences in list items', () => {
		const lines = ['- item', '  ```js', '  a();', '  ```', 'text'];
		assert.strictEqual(isInsideFencedCodeBlock(lines, 2), true);
		assert.strictEqual(isInsideFencedCodeBlock(lines, 4), false);
	});

	void it('treats an unclosed fence as running to the end of the document', () => {
		assert.strictEqual(isInsideFencedCodeBlock(['```js', 'a();', 'b();'], 2), true);
	});

	void it('does not treat inline code as a fence', () => {
		assert.strictEqual(isInsideFencedCodeBlock(['```inline```', 'text'], 1), false);
	});
});
