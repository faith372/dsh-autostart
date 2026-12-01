/**
 * dsh-autostart — host half.
 *
 * Exposes three loopback-only routes for the sidebar switch:
 *   GET  api/dsh-autostart/status   — is the logon task registered, with what delay
 *   POST api/dsh-autostart/enable   — register the task, then drop the old Startup shortcut
 *   POST api/dsh-autostart/disable  — unregister the task
 *
 * The task's presence in Task Scheduler is the single source of truth, so the
 * status route re-reads it instead of keeping a copy that a `schtasks /Delete`
 * from outside would silently invalidate.
 */

import { existsSync } from 'node:fs';
import {
	createLogonTask,
	deleteLogonTask,
	readLogonTask,
	removeStartupShortcut,
	startupShortcutPath,
} from './lib/autostart.js';
import { isLoopbackRequest, writeJson } from './lib/http.js';

export const name = 'dsh-autostart';

/** The browser half reads its status from these routes. */
export const inject = ['webServer'];

/** Route prefix, document-relative on the client side. */
const API_PREFIX = '/api/dsh-autostart';

/** Fallbacks when the row config omits a value. */
const DEFAULTS = { taskName: 'DeepSeek Harness', delaySeconds: 30 };

/** The account the logon trigger starts for. */
function currentUser() {
	const user = process.env.USERNAME;
	if (typeof user !== 'string' || user.length === 0) return undefined;
	const domain = process.env.USERDOMAIN;
	return typeof domain === 'string' && domain.length > 0 ? domain + '\\' + user : user;
}

/**
 * Host body.
 * @param ctx - host root context.
 * @param config - this row's config: `taskName`, `delaySeconds`.
 */
export function apply(ctx, config) {
	const taskName =
		typeof config?.taskName === 'string' && config.taskName.trim().length > 0
			? config.taskName.trim()
			: DEFAULTS.taskName;
	const delaySeconds = Number.isFinite(config?.delaySeconds)
		? Math.max(0, Math.min(3600, Math.trunc(config.delaySeconds)))
		: DEFAULTS.delaySeconds;
	const exePath = process.execPath;
	const supported = process.platform === 'win32';

	/** Current state, read back from Task Scheduler and the Startup folder. */
	const snapshot = async () => {
		const task = supported ? await readLogonTask(taskName) : { exists: false, error: 'unsupported-platform' };
		const shortcut = startupShortcutPath();
		const registeredCommand = typeof task.command === 'string' && task.command.length > 0 ? task.command : null;
		return {
			ok: true,
			supported,
			platform: process.platform,
			taskName,
			enabled: task.exists === true,
			taskState: task.state ?? null,
			delaySeconds: task.exists ? (task.delaySeconds ?? delaySeconds) : delaySeconds,
			configuredDelaySeconds: delaySeconds,
			command: registeredCommand ?? exePath,
			currentExe: exePath,
			commandMatches:
				registeredCommand !== null && registeredCommand.toLowerCase() === exePath.toLowerCase(),
			startupShortcut: {
				path: shortcut ?? null,
				present: shortcut !== undefined && existsSync(shortcut),
			},
			checkedAt: new Date().toISOString(),
			error: task.error ?? null,
		};
	};

	/** Register the logon task, then retire the Startup shortcut it replaces. */
	const enable = async () => {
		if (!supported) return { status: 501, body: { ok: false, error: 'auto-start control is Windows-only' } };
		const created = await createLogonTask({
			taskName,
			exePath,
			delaySeconds,
			user: currentUser(),
		});
		if (!created.ok) {
			return { status: 500, body: { ...(await snapshot()), ok: false, error: created.error } };
		}
		const removedStartupShortcut = removeStartupShortcut();
		return { status: 200, body: { ...(await snapshot()), removedStartupShortcut } };
	};

	/** Unregister the logon task; a task that is already gone is not an error. */
	const disable = async () => {
		if (!supported) return { status: 501, body: { ok: false, error: 'auto-start control is Windows-only' } };
		const removed = await deleteLogonTask(taskName);
		if (!removed.ok) {
			return { status: 500, body: { ...(await snapshot()), ok: false, error: removed.error } };
		}
		return { status: 200, body: { ...(await snapshot()), removedTask: removed.removed } };
	};

	/**
	 * Wrap one handler with the trust fence, method check, and error reporting.
	 * @param method - the accepted HTTP method.
	 * @param handler - the body; returns `{ status, body }`.
	 */
	const route = (method, handler) => async (req, res) => {
		if (!isLoopbackRequest(req)) {
			writeJson(res, 403, { ok: false, error: 'forbidden: loopback-only' });
			return;
		}
		if (req.method !== method) {
			writeJson(res, 405, { ok: false, error: 'method not allowed' });
			return;
		}
		try {
			const result = await handler();
			writeJson(res, result.status, result.body);
		} catch (error) {
			writeJson(res, 500, { ok: false, error: error instanceof Error ? error.message : 'unexpected failure' });
		}
	};

	const mount = () => {
		const routes = [
			{
				kind: 'exact',
				path: API_PREFIX + '/status',
				handler: route('GET', async () => ({ status: 200, body: await snapshot() })),
			},
			{ kind: 'exact', path: API_PREFIX + '/enable', handler: route('POST', enable) },
			{ kind: 'exact', path: API_PREFIX + '/disable', handler: route('POST', disable) },
		];
		const disposers = [];
		for (const entry of routes) {
			try {
				disposers.push(ctx.webServer.register(entry));
			} catch {
				// A host that refuses one route must not take the switch down.
			}
		}
		return () => {
			for (const dispose of disposers) {
				try {
					dispose();
				} catch {
					// The route fiber is already gone during shutdown.
				}
			}
		};
	};

	if (typeof ctx?.effect === 'function') ctx.effect(mount, 'dsh-autostart: host routes');
	else mount();
}
