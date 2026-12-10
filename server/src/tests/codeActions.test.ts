/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as assert from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as path from 'node:path';
import { it } from 'node:test';
import {
	ApplyWorkspaceEditRequest, CodeAction, CodeActionRequest, ConfigurationRequest, createProtocolConnection,
	DidOpenTextDocumentNotification, DocumentDiagnosticReportKind, DocumentDiagnosticRequest, ExecuteCommandRequest,
	InitializedNotification, InitializeRequest, Range, TextDocumentEdit, TextEdit, WorkspaceEdit
} from 'vscode-languageserver/node';
import { URI } from 'vscode-uri';

void it('applies the fixes of the selected rule for each fix all rule problems action', { timeout: 20_000 }, async (context) => {
	const root = path.resolve(__dirname, '../../..');
	const uri = URI.file(path.join(root, 'server', 'test.js')).toString();
	const child = spawn(process.execPath, [path.resolve(__dirname, '../eslintServer.js'), '--stdio'], { cwd: root, stdio: 'pipe' });
	const connection = createProtocolConnection(child.stdout, child.stdin);
	child.once('exit', () => connection.dispose());
	context.after(async () => {
		connection.dispose();
		if (child.exitCode === null && child.signalCode === null) {
			const exited = once(child, 'exit');
			child.kill();
			await exited;
		}
	});
	connection.onRequest(ConfigurationRequest.type, params => params.items.map(() => ({
		validate: 'on',
		workingDirectory: { directory: root, '!cwd': true },
		options: { overrideConfigFile: true, overrideConfig: { rules: { 'no-var': 'error', 'dot-notation': 'error' } } }
	})));
	const appliedEdits: WorkspaceEdit[] = [];
	connection.onRequest(ApplyWorkspaceEditRequest.type, params => {
		appliedEdits.push(params.edit);
		return { applied: true };
	});
	connection.listen();
	await connection.sendRequest(InitializeRequest.type, {
		processId: process.pid,
		rootUri: URI.file(root).toString(),
		capabilities: {
			workspace: { configuration: true, applyEdit: true },
			textDocument: { codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix'] } } } }
		}
	});
	await connection.sendNotification(InitializedNotification.type, {});
	await connection.sendNotification(DidOpenTextDocumentNotification.type, {
		textDocument: { uri, languageId: 'javascript', version: 1, text: 'var a = x[\'y\'];\nvar b = x[\'z\'];\n' }
	});
	const report = await connection.sendRequest(DocumentDiagnosticRequest.type, { textDocument: { uri } });
	if (report.kind !== DocumentDiagnosticReportKind.Full) {
		assert.fail('Expected a full diagnostic report');
	}
	const actions = await connection.sendRequest(CodeActionRequest.type, {
		textDocument: { uri },
		range: Range.create(0, 0, 0, 15),
		context: { diagnostics: report.items.filter(diagnostic => diagnostic.range.start.line === 0), only: ['quickfix'] }
	});
	const result: Record<string, string[]> = {};
	for (const action of (actions ?? []).filter(CodeAction.is)) {
		if (action.command?.command === 'eslint.applySameFixes') {
			appliedEdits.length = 0;
			await connection.sendRequest(ExecuteCommandRequest.type, { command: action.command.command, arguments: action.command.arguments });
			const edits = (appliedEdits[0]?.documentChanges as TextDocumentEdit[] | undefined)?.[0].edits ?? [];
			result[action.title] = edits.map(edit => (edit as TextEdit).newText);
		}
	}
	assert.deepStrictEqual(result, {
		'Fix all no-var problems': ['let', 'let'],
		'Fix all dot-notation problems': ['.y', '.z']
	});
});
