/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';

import type { ExtensionContext } from 'vscode';

function activateExtension(state: string, rejectDispose = false, startError?: Error) {
	const calls: string[] = [];
	const loggedErrors: unknown[] = [];
	const commands = new Map<string, () => Promise<void>>();
	const disposable = { dispose: () => undefined };
	const createClient = (clientState: string, shouldFailStart = false) => ({
		state: clientState,
		start: async () => {
			calls.push('start');
			if (shouldFailStart) {
				throw startError;
			}
		},
		restart: async () => { calls.push('restart'); },
		dispose: async () => {
			calls.push('dispose');
			if (rejectDispose) {
				throw new Error('dispose failed');
			}
		},
		info: (message: string) => { calls.push(message); },
		error: (message: string, error?: unknown) => {
			calls.push(message);
			loggedErrors.push(error);
		}
	});
	let client = createClient(state);
	let firstClient = true;
	const modules: Record<string, unknown> = {
		vscode: {
			window: {
				createOutputChannel: () => disposable
			},
			workspace: {
				textDocuments: [{}],
				onDidOpenTextDocument: () => disposable,
				onDidChangeConfiguration: () => disposable,
				onDidChangeWorkspaceFolders: () => disposable
			},
			commands: {
				registerCommand: (name: string, handler: () => Promise<void>) => {
					commands.set(name, handler);
					return disposable;
				}
			}
		},
		'vscode-languageclient/node': {
			State: { Stopped: 'stopped', StartFailed: 'failed' }
		},
		'./shared/settings': { Validate: { off: 'off' } },
		'./node-utils': {},
		'./vscode-utils': {},
		'./tasks': { TaskProvider: class { start() {} } },
		'./validator': { Validator: class { check() { return 'on'; } } },
		'./client': {
			ESLintClient: {
				create: () => {
					calls.push('create');
					if (firstClient) {
						firstClient = false;
					} else {
						client = createClient('running', startError !== undefined);
					}
					return [client, () => undefined, { dispose: () => { calls.push('dispose registrations'); } }];
				}
			}
		}
	};
	const exports = {} as { activate(context: ExtensionContext): void };
	runInNewContext(readFileSync(require.resolve('../extension'), 'utf8'), {
		exports,
		require: (id: string) => modules[id] ?? require(id)
	});
	exports.activate({ subscriptions: [] } as unknown as ExtensionContext);
	calls.length = 0;
	return { calls, loggedErrors, restart: commands.get('eslint.restart')! };
}

void describe('Restart ESLint Server', () => {
	void it('restarts the client when the server is stopped', async () => {
		const { calls, restart } = activateExtension('stopped');
		await restart();
		assert.deepStrictEqual(calls, ['restart', 'ESLint server restarted.']);
	});

	void it('disposes client registrations before recreating a failed client', async () => {
		const { calls, restart } = activateExtension('failed', true);
		await restart();
		assert.deepStrictEqual(calls, ['dispose', 'dispose registrations', 'create', 'start', 'ESLint server restarted.']);
	});

	void it('does not replace a failed client more than once for concurrent restarts', async () => {
		const { calls, restart } = activateExtension('failed', true);
		await Promise.all([restart(), restart()]);
		assert.deepStrictEqual(calls, ['dispose', 'dispose', 'dispose registrations', 'create', 'start', 'ESLint server restarted.']);
	});

	void it('logs the original error when the replacement client fails to start', async () => {
		const originalError = new Error('original spawn error');
		const { calls, loggedErrors, restart } = activateExtension('failed', true, originalError);
		await restart();
		assert.deepStrictEqual(calls, ['dispose', 'dispose registrations', 'create', 'start', 'Starting the server failed.']);
		assert.deepStrictEqual(loggedErrors, [originalError]);
	});

	void it('restarts an existing running server', async () => {
		const { calls, restart } = activateExtension('running');
		await restart();
		assert.deepStrictEqual(calls, ['restart', 'ESLint server restarted.']);
	});
});
