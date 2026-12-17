/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import type { Disposable, FileSystemWatcher, workspace as Workspace } from 'vscode';

import type { Validator } from './validator';

export type WatchWorkspace = Pick<typeof Workspace, 'workspaceFolders' | 'getConfiguration' | 'createFileSystemWatcher' | 'onDidChangeConfiguration' | 'onDidChangeWorkspaceFolders'>;

export async function restartAfterConfigurationChange(validator: Validator, restart: () => PromiseLike<unknown>, refresh: () => void): Promise<void> {
	validator.clear();
	await restart();
	refresh();
}

export class ConfigurationFileWatcher implements Disposable {

	private readonly subscriptions: Disposable[];
	private watchers: Disposable[] = [];
	private timer: ReturnType<typeof setTimeout> | undefined;
	private restarting = false;
	private activeRestart: Promise<void> | undefined;
	private pending = false;
	private disposed = false;

	public constructor(
		private readonly workspace: WatchWorkspace,
		private readonly restart: () => Promise<void>,
		private readonly onError: (error: unknown) => void
	) {
		this.subscriptions = [
			workspace.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration('eslint.watchFiles')) {
					this.update();
				}
			}),
			workspace.onDidChangeWorkspaceFolders(() => this.update())
		];
		this.update();
	}

	private update(): void {
		this.watchers.forEach(watcher => watcher.dispose());
		this.watchers = [];
		for (const folder of this.workspace.workspaceFolders ?? [undefined]) {
			const patterns = this.workspace.getConfiguration('eslint', folder?.uri).get<unknown>('watchFiles', []);
			if (!Array.isArray(patterns)) {
				continue;
			}
			for (const pattern of new Set(patterns)) {
				if (typeof pattern !== 'string' || pattern.trim().length === 0) {
					continue;
				}
				const watcher: FileSystemWatcher = this.workspace.createFileSystemWatcher(folder === undefined ? pattern : {
					baseUri: folder.uri,
					base: folder.uri.fsPath,
					pattern
				});
				this.watchers.push(watcher,
					watcher.onDidCreate(() => this.scheduleRestart()),
					watcher.onDidChange(() => this.scheduleRestart()),
					watcher.onDidDelete(() => this.scheduleRestart())
				);
			}
		}
	}

	private scheduleRestart(): void {
		if (this.disposed) {
			return;
		}
		this.pending = true;
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
		}
		this.timer = setTimeout(() => {
			this.timer = undefined;
			if (!this.disposed && !this.restarting) {
				this.activeRestart = this.restartServer();
			}
		}, 250);
	}

	private async restartServer(): Promise<void> {
		if (this.disposed || this.restarting) {
			return;
		}
		this.pending = false;
		this.restarting = true;
		try {
			await this.restart();
		} catch (error) {
			this.onError(error);
		} finally {
			this.restarting = false;
			if (this.pending) {
				this.scheduleRestart();
			}
		}
	}

	/** Wait for a restart that was in progress when the watcher was disposed. */
	public async waitForRestart(): Promise<void> {
		await this.activeRestart;
	}

	public dispose(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;
		this.pending = false;
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
		}
		this.watchers.forEach(watcher => watcher.dispose());
		this.subscriptions.forEach(subscription => subscription.dispose());
	}
}
