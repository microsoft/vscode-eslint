/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as assert from 'node:assert';
import { describe, it } from 'node:test';
import type { FileSystemWatcher, GlobPattern, TextDocument, Uri, WorkspaceFolder } from 'vscode';
import { ConfigurationFileWatcher, restartAfterConfigurationChange, WatchWorkspace } from '../configurationFileWatcher';

import { Validate } from '../shared/settings';
import { Validator } from '../validator';

function event<T>() {
	const listeners = new Set<(value: T) => unknown>();
	return {
		listen: (listener: (value: T) => unknown) => {
			listeners.add(listener);
			return { dispose: () => { listeners.delete(listener); } };
		},
		fire: (value: T) => { listeners.forEach(listener => listener(value)); }
	};
}

function createWorkspace(patterns: Record<string, unknown> = {}) {
	const changed = event<{ affectsConfiguration(section: string): boolean }>();
	const foldersChanged = event<void>();
	const watchers: { pattern: GlobPattern; create: ReturnType<typeof event<Uri>>; change: ReturnType<typeof event<Uri>>; remove: ReturnType<typeof event<Uri>>; disposed: boolean }[] = [];
	const workspace = {
		workspaceFolders: undefined as WorkspaceFolder[] | undefined,
		getConfiguration: (_section: string, uri?: Uri) => ({ get: () => patterns[uri?.fsPath ?? 'global'] ?? [] }),
		onDidChangeConfiguration: changed.listen,
		onDidChangeWorkspaceFolders: foldersChanged.listen,
		createFileSystemWatcher: (pattern: GlobPattern): FileSystemWatcher => {
			const item = { pattern, create: event<Uri>(), change: event<Uri>(), remove: event<Uri>(), disposed: false };
			watchers.push(item);
			return {
				onDidCreate: item.create.listen,
				onDidChange: item.change.listen,
				onDidDelete: item.remove.listen,
				dispose: () => { item.disposed = true; }
			} as unknown as FileSystemWatcher;
		}
	};
	return { workspace: workspace as unknown as WatchWorkspace, folders: workspace, watchers, changed, foldersChanged };
}

void describe('Additional configuration file watchers', () => {
	void it('is opt-in and ignores malformed settings', () => {
		for (const value of [undefined, null, true, {}, [null, 1, '', '  ']]) {
			const test = createWorkspace({ global: value });
			const watcher = new ConfigurationFileWatcher(test.workspace, async () => {}, () => {});
			assert.strictEqual(test.watchers.length, 0);
			watcher.dispose();
		}
	});

	void it('scopes patterns to each workspace folder and updates them without reloading', () => {
		const patterns: Record<string, unknown> = { '/a': ['config/**/*.js', 'config/**/*.js'], '/b': ['rules.mjs'] };
		const test = createWorkspace(patterns);
		test.folders.workspaceFolders = ['/a', '/b'].map(fsPath => ({ uri: { fsPath } } as unknown as WorkspaceFolder));
		const watcher = new ConfigurationFileWatcher(test.workspace, async () => {}, () => {});
		assert.deepStrictEqual(test.watchers.map(item => item.pattern), [
			{ baseUri: { fsPath: '/a' }, base: '/a', pattern: 'config/**/*.js' },
			{ baseUri: { fsPath: '/b' }, base: '/b', pattern: 'rules.mjs' }
		]);
		patterns['/a'] = ['new.cjs'];
		test.changed.fire({ affectsConfiguration: section => section === 'eslint.watchFiles' });
		assert.ok(test.watchers[0].disposed && test.watchers[1].disposed);
		assert.strictEqual((test.watchers[2].pattern as { pattern: string }).pattern, 'new.cjs');
		test.folders.workspaceFolders = [];
		test.foldersChanged.fire();
		assert.ok(test.watchers.every(item => item.disposed));
		watcher.dispose();
	});

	void it('coalesces create, change and delete bursts into one restart', async (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] });
		const test = createWorkspace({ global: ['rules.mjs'] });
		let restarts = 0;
		const watcher = new ConfigurationFileWatcher(test.workspace, async () => { restarts++; }, () => {});
		context.after(() => watcher.dispose());
		test.watchers[0].create.fire({} as Uri);
		test.watchers[0].change.fire({} as Uri);
		test.watchers[0].remove.fire({} as Uri);
		context.mock.timers.tick(249);
		assert.strictEqual(restarts, 0);
		context.mock.timers.tick(1);
		assert.strictEqual(restarts, 1);
		await Promise.resolve();
	});

	void it('re-probes failed open documents before restarting and refreshing diagnostics', async (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] });
		const test = createWorkspace({ global: ['rules.mjs'] });
		const validator = new Validator({
			workspaceFolders: undefined,
			getWorkspaceFolder: () => undefined,
			getConfiguration: () => ({
				get: (key: string, fallback: unknown) => key === 'probe' ? ['javascript'] : fallback
			}) as ReturnType<WatchWorkspace['getConfiguration']>
		});
		const document = { languageId: 'javascript', uri: { scheme: 'file', toString: () => 'file:///sample.js' } } as TextDocument;
		validator.add(document.uri);
		assert.strictEqual(validator.check(document), Validate.off);

		const observed: Validate[] = [];
		let finishRestart!: () => void;
		const restart = new Promise<void>(resolve => { finishRestart = resolve; });
		const watcher = new ConfigurationFileWatcher(test.workspace, () => restartAfterConfigurationChange(
			validator,
			() => { observed.push(validator.check(document)); return restart; },
			() => { observed.push(validator.check(document)); }
		), (error) => { throw error; });
		context.after(() => watcher.dispose());

		test.watchers[0].change.fire({} as Uri);
		context.mock.timers.tick(250);
		assert.deepStrictEqual(observed, [Validate.probe]);
		finishRestart();
		await restart;
		assert.deepStrictEqual(observed, [Validate.probe, Validate.probe]);
	});

	void it('serializes restarts and keeps changes received during a restart', async (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] });
		const test = createWorkspace({ global: ['rules.mjs'] });
		let complete: () => void = () => {};
		let restarts = 0;
		const watcher = new ConfigurationFileWatcher(test.workspace, () => {
			restarts++;
			return new Promise<void>(resolve => { complete = resolve; });
		}, () => {});
		context.after(() => watcher.dispose());
		test.watchers[0].change.fire({} as Uri);
		context.mock.timers.tick(250);
		test.watchers[0].change.fire({} as Uri);
		context.mock.timers.tick(250);
		assert.strictEqual(restarts, 1);
		complete();
		await Promise.resolve();
		context.mock.timers.tick(250);
		assert.strictEqual(restarts, 2);
		complete();
		await Promise.resolve();
	});

	void it('disposes watchers and cancels a queued restart', (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] });
		const test = createWorkspace({ global: ['rules.mjs'] });
		let restarts = 0;
		const watcher = new ConfigurationFileWatcher(test.workspace, async () => { restarts++; }, () => {});
		test.watchers[0].change.fire({} as Uri);
		watcher.dispose();
		context.mock.timers.tick(500);
		assert.strictEqual(restarts, 0);
		assert.ok(test.watchers[0].disposed);
		test.changed.fire({ affectsConfiguration: () => true });
		assert.strictEqual(test.watchers.length, 1);
	});

	void it('waits for an active restart on disposal and does not run queued changes', async (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] });
		const test = createWorkspace({ global: ['rules.mjs'] });
		let complete!: () => void;
		let restarts = 0;
		const watcher = new ConfigurationFileWatcher(test.workspace, () => {
			restarts++;
			return new Promise<void>(resolve => { complete = resolve; });
		}, () => {});
		context.after(() => watcher.dispose());
		test.watchers[0].change.fire({} as Uri);
		context.mock.timers.tick(250);
		test.watchers[0].change.fire({} as Uri);
		watcher.dispose();

		let stopped = false;
		const shutdown = watcher.waitForRestart().then(() => { stopped = true; });
		await Promise.resolve();
		assert.strictEqual(stopped, false);
		complete();
		await shutdown;
		context.mock.timers.tick(500);
		assert.strictEqual(stopped, true);
		assert.strictEqual(restarts, 1);
	});

	void it('reports restart failures and can restart again', async (context) => {
		context.mock.timers.enable({ apis: ['setTimeout'] });
		const test = createWorkspace({ global: ['rules.mjs'] });
		const error = new Error('Failed to restart');
		const errors: unknown[] = [];
		let restarts = 0;
		const watcher = new ConfigurationFileWatcher(test.workspace, async () => { restarts++; throw error; }, caught => errors.push(caught));
		context.after(() => watcher.dispose());
		test.watchers[0].change.fire({} as Uri);
		context.mock.timers.tick(250);
		await Promise.resolve();
		assert.deepStrictEqual(errors, [error]);
		test.watchers[0].change.fire({} as Uri);
		context.mock.timers.tick(250);
		assert.strictEqual(restarts, 2);
		await Promise.resolve();
	});
});
