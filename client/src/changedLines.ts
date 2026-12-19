export async function changedLines(patch: string): Promise<Set<number>> {
	const { patchCoordinates } = await import(/* webpackMode: "eager" */ '@mattbusel/throng-review/coordinates');
	const lines = new Set<number>();
	for (const row of patchCoordinates(patch)) {
		if (row.type === 'added') {
			lines.add(row.newLine - 1);
		}
	}
	return lines;
}

interface Location {
	readonly line: number;
	readonly character: number;
}

interface Problem {
	readonly range: { readonly start: Location };
}

export class ChangedProblemNavigator {
	private readonly visits = new WeakMap<object, { problems: readonly Problem[]; index: number }>();

	public next<T extends Problem>(document: object, problems: readonly T[], cursor: Location): T | undefined {
		const previous = this.visits.get(document);
		if (problems.length === 0) {
			this.visits.delete(document);
			return undefined;
		}

		// A position alone cannot distinguish two rules reporting the same token.
		const last = previous?.problems[previous.index]?.range.start;
		let index: number;
		if (previous && last && last.line === cursor.line && last.character === cursor.character &&
			previous.problems.length === problems.length && problems.every((problem, i) => previous.problems[i] === problem)) {
			index = (previous.index + 1) % problems.length;
		} else {
			index = problems.findIndex(({ range: { start } }) =>
				start.line > cursor.line || (start.line === cursor.line && start.character > cursor.character));
			if (index === -1) {
				index = 0;
			}
		}
		this.visits.set(document, { problems, index });
		return problems[index];
	}
}
