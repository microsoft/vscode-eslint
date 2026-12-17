/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

type Fence = {
	marker: string;
	length: number;
	info: string;
};

// Leading whitespace is accepted so that fences nested in list items are recognized.
const fencePattern = /^\s*(`{3,}|~{3,})(.*)$/;

function parseFence(line: string): Fence | undefined {
	const match = fencePattern.exec(line);
	if (match === null) {
		return undefined;
	}
	const [, run, info] = match;
	// The info string of a backtick fence cannot contain backticks: such a line is inline code.
	if (run[0] === '`' && info.includes('`')) {
		return undefined;
	}
	return { marker: run[0], length: run.length, info: info.trim() };
}

function closes(openFence: Fence, fence: Fence): boolean {
	return fence.marker === openFence.marker && fence.length >= openFence.length && fence.info === '';
}

/**
 * Returns true if the line at `lineIndex` is a content line of a fenced code block
 * (```` ``` ```` or `~~~`). The fence lines themselves are not content lines.
 * A fence that is never closed runs to the end of the document.
 */
export function isInsideFencedCodeBlock(lines: string[], lineIndex: number): boolean {
	let openFence: Fence | undefined;

	const insideLines = lines.map((line) => {
		const fence = parseFence(line);
		if (openFence === undefined) {
			openFence = fence;
			return false;
		}
		if (fence !== undefined && closes(openFence, fence)) {
			openFence = undefined;
			return false;
		}
		return true;
	});

	return insideLines[lineIndex];
}
