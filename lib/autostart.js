/**
 * dsh-autostart — Windows logon auto-start through Task Scheduler.
 *
 * The Startup folder owns a `.lnk`, which is invisible from inside the app and
 * cannot express a delay. This module registers the running executable as a
 * per-user logon task instead: Task Scheduler shows it, its trigger carries an
 * ISO-8601 delay, and removing it leaves no residue.
 *
 * `schtasks /SC ONLOGON` is rejected ("Access is denied") under a filtered
 * administrator token, while the ScheduledTasks cmdlets accept a logon trigger
 * for the current user without elevation, so every operation here goes through
 * `powershell.exe` and the cmdlets.
 */

import { execFile } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Windows PowerShell: always present, unlike `pwsh`. */
const POWERSHELL = 'powershell.exe';

/** Startup-folder shortcut the earlier, file-based auto-start used. */
const STARTUP_SHORTCUT_NAME = 'DeepSeek Harness.lnk';

/** Upper bound on one Task Scheduler round trip. */
const COMMAND_TIMEOUT_MS = 20_000;

/**
 * Quote one value as a PowerShell single-quoted literal.
 * @param value - the raw value.
 * @returns the literal, with embedded quotes doubled.
 */
export function psLiteral(value) {
	return "'" + String(value).replace(/'/g, "''") + "'";
}

/**
 * Run one PowerShell script and capture its output.
 * @param script - the script body, already escaped.
 * @returns exit code plus captured streams; a spawn failure reports `code` null.
 */
export function runPowerShell(script) {
	return new Promise((resolve) => {
		execFile(
			POWERSHELL,
			['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
			{ windowsHide: true, timeout: COMMAND_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
			(error, stdout, stderr) => {
				resolve({
					code: error === null ? 0 : typeof error.code === 'number' ? error.code : null,
					stdout: String(stdout ?? ''),
					stderr: String(stderr ?? ''),
					failed: error !== null,
				});
			},
		);
	});
}

/**
 * Parse the ISO-8601 duration Task Scheduler stores on a trigger.
 * @param value - a value such as `PT30S`, `PT1M`, or an empty string.
 * @returns whole seconds, or null when the value is absent or unparsable.
 */
export function parseIsoDuration(value) {
	if (typeof value !== 'string') return null;
	const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
	if (match === null) return null;
	const [days, hours, minutes, seconds] = match.slice(1).map((part) => (part === undefined ? 0 : Number(part)));
	if (![days, hours, minutes, seconds].every(Number.isFinite)) return null;
	return days * 86_400 + hours * 3600 + minutes * 60 + seconds;
}

/**
 * Render whole seconds as the ISO-8601 duration Task Scheduler accepts.
 * @param seconds - non-negative whole seconds.
 * @returns a value such as `PT30S`.
 */
export function toIsoDuration(seconds) {
	const total = Number.isFinite(seconds) ? Math.max(0, Math.trunc(seconds)) : 0;
	if (total === 0) return '';
	return 'PT' + total + 'S';
}

/**
 * Read the registered logon task, if any.
 * @param taskName - the Task Scheduler task name.
 * @returns `{ exists, state, delaySeconds, command, arguments, userId, error }`.
 */
export async function readLogonTask(taskName) {
	if (process.platform !== 'win32') return { exists: false, error: 'unsupported-platform' };
	const script = [
		"$ErrorActionPreference = 'Stop'",
		'$name = ' + psLiteral(taskName),
		'try { $task = Get-ScheduledTask -TaskName $name -ErrorAction Stop } catch { \'{"exists":false}\'; exit 0 }',
		'$trigger = @($task.Triggers)[0]',
		'$action = @($task.Actions)[0]',
		'$delay = ""',
		'if ($null -ne $trigger -and $null -ne $trigger.Delay) { $delay = [string]$trigger.Delay }',
		'$command = ""',
		'if ($null -ne $action) { $command = [string]$action.Execute }',
		'$arguments = ""',
		'if ($null -ne $action) { $arguments = [string]$action.Arguments }',
		'[pscustomobject]@{',
		'  exists = $true',
		'  state = [string]$task.State',
		'  delay = $delay',
		'  command = $command',
		'  arguments = $arguments',
		'  userId = [string]$task.Principal.UserId',
		'} | ConvertTo-Json -Compress',
	].join('\n');
	const run = await runPowerShell(script);
	const text = run.stdout.trim();
	if (text.length === 0) {
		return { exists: false, error: run.failed ? run.stderr.trim() || 'task query failed' : 'task query returned nothing' };
	}
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { exists: false, error: 'task query returned unreadable output: ' + text.slice(0, 200) };
	}
	if (parsed?.exists !== true) return { exists: false };
	return {
		exists: true,
		state: typeof parsed.state === 'string' ? parsed.state : null,
		delaySeconds: parseIsoDuration(parsed.delay),
		command: typeof parsed.command === 'string' ? parsed.command : null,
		arguments: typeof parsed.arguments === 'string' ? parsed.arguments : '',
		userId: typeof parsed.userId === 'string' ? parsed.userId : null,
		error: null,
	};
}

/**
 * Register (or replace) the per-user logon task for this executable.
 * @param options - task name, executable, delay, and the account to start for.
 * @returns `{ ok, error }`.
 */
export async function createLogonTask(options) {
	if (process.platform !== 'win32') return { ok: false, error: 'unsupported-platform' };
	const delay = toIsoDuration(options.delaySeconds);
	const script = [
		"$ErrorActionPreference = 'Stop'",
		'$name = ' + psLiteral(options.taskName),
		'$exe = ' + psLiteral(options.exePath),
		'$workdir = ' + psLiteral(dirname(options.exePath)),
		'$delay = ' + psLiteral(delay),
		'$user = ' + psLiteral(options.user ?? ''),
		'try {',
		'  $action = New-ScheduledTaskAction -Execute $exe -WorkingDirectory $workdir',
		'  if ($user -ne "") { $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user }',
		'  else { $trigger = New-ScheduledTaskTrigger -AtLogOn }',
		'  if ($delay -ne "") { $trigger.Delay = $delay }',
		'  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)',
		'  Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null',
		'  \'{"ok":true}\'',
		'} catch {',
		'  [pscustomobject]@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress',
		'}',
	].join('\n');
	const run = await runPowerShell(script);
	const text = run.stdout.trim();
	if (text.length === 0) return { ok: false, error: run.stderr.trim() || 'task registration produced no output' };
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, error: 'task registration returned unreadable output: ' + text.slice(0, 200) };
	}
	if (parsed?.ok !== true) return { ok: false, error: typeof parsed?.error === 'string' ? parsed.error : 'task registration failed' };
	return { ok: true, error: null };
}

/**
 * Remove the logon task when it exists.
 * @param taskName - the Task Scheduler task name.
 * @returns `{ ok, removed, error }`; a missing task is a successful no-op.
 */
export async function deleteLogonTask(taskName) {
	if (process.platform !== 'win32') return { ok: false, removed: false, error: 'unsupported-platform' };
	const script = [
		"$ErrorActionPreference = 'Stop'",
		'$name = ' + psLiteral(taskName),
		'try { $null = Get-ScheduledTask -TaskName $name -ErrorAction Stop } catch { \'{"ok":true,"removed":false}\'; exit 0 }',
		'try {',
		'  Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction Stop',
		'  \'{"ok":true,"removed":true}\'',
		'} catch {',
		'  [pscustomobject]@{ ok = $false; removed = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress',
		'}',
	].join('\n');
	const run = await runPowerShell(script);
	const text = run.stdout.trim();
	if (text.length === 0) return { ok: false, removed: false, error: run.stderr.trim() || 'task removal produced no output' };
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, removed: false, error: 'task removal returned unreadable output: ' + text.slice(0, 200) };
	}
	if (parsed?.ok !== true) return { ok: false, removed: false, error: typeof parsed?.error === 'string' ? parsed.error : 'task removal failed' };
	return { ok: true, removed: parsed.removed === true, error: null };
}

/**
 * Path of the Startup-folder shortcut the earlier auto-start used.
 * @returns the absolute path, or undefined when the profile variable is absent.
 */
export function startupShortcutPath() {
	const appData = process.env.APPDATA;
	if (typeof appData !== 'string' || appData.length === 0) return undefined;
	return join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', STARTUP_SHORTCUT_NAME);
}

/**
 * Delete the Startup-folder shortcut so only one mechanism starts the app.
 * @returns true when a shortcut was removed.
 */
export function removeStartupShortcut() {
	const file = startupShortcutPath();
	if (file === undefined || !existsSync(file)) return false;
	try {
		rmSync(file, { force: true });
		return true;
	} catch {
		return false;
	}
}
