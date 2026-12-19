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
