/**
 * dsh-autostart — browser half.
 *
 * A settings page, reached from Settings → 开机自启: one switch that registers
 * the desktop app as a Windows logon task (Task Scheduler, with a delay), plus
 * the facts the switch is acting on. Nothing is seated in the sidebar.
 *
 * States are explicit: `loading` (no answer yet), `unsupported` (not Windows),
 * `error` (Task Scheduler could not be read) and `ready`. Only `ready` shows a
 * switch that can act, so an unreadable state is never presented as "off".
 *
 * Registration: `settings.section` (declared by @deepseek-ai/dsh-client-ui-settings)
 * with `{ id, order, label, locale }`; text comes from this plugin's own locale
 * namespace. Switch geometry, colors, focus ring, and the row/card metrics are
 * copied from the host's own controls so the page matches the rest of Settings.
 *
 * Hand-authored in the lazily-materialized CJS shape the client module system
 * serves (see @deepseek-ai/dsh-client-modules); `react` comes from the frozen
 * platform module table.
 */

window.__ModuleLoader__.load({
	id: 'dsh-autostart',
	factory(require) {
		const React = require('react');
		const h = React.createElement;

		/** Locale namespace owned by this plugin. */
		const NS = 'dsh.autostart';

		/** Slot entry id, also the settings section key. */
		const SECTION_ID = 'dsh-autostart';

		/** Stable id for the description line the switch points at. */
		const DESCRIPTION_ID = 'dsh-autostart-description';

		/** Document-relative routes: the GUI is served with `<base href="./">`. */
		const STATUS_PATH = 'api/dsh-autostart/status';
		const ENABLE_PATH = 'api/dsh-autostart/enable';
		const DISABLE_PATH = 'api/dsh-autostart/disable';

		/** Reading the task may run one PowerShell query; stay above its cap. */
		const STATUS_TIMEOUT_MS = 25000;

		/** Enabling reads the task before and after registering it. */
		const ACTION_TIMEOUT_MS = 50000;

		/** This page's copy. Sentences are concatenated, so their joins carry the punctuation. */
		const en = {
			nav: 'Logon auto-start',
			title: 'Logon auto-start',
			intro:
				'Start the DSH desktop app when you sign in to Windows. The app registers a logon task in Task Scheduler instead of adding a Startup-folder shortcut; enabling also removes the old shortcut.',
			rowTitle: 'Start at sign-in',
			rowOn: 'Registered as a Task Scheduler logon task',
			rowOff: 'No logon task is registered.',
			rowDelay: '; it starts ',
			rowDelayUnit: ' seconds after sign-in.',
			rowImmediate: '; it starts as soon as you sign in.',
			unavailable: 'Auto-start control is available on Windows only.',
			unknown: 'Task Scheduler could not be read, so the current state is unknown.',
			task: 'Task',
			target: 'Task target',
			currentProgram: 'Current program',
			state: 'State',
			stateReady: 'Ready',
			stateRunning: 'Running',
			stateDisabled: 'Disabled',
			stateUnknown: 'Unknown',
			refresh: 'Read again',
			refreshing: 'Reading…',
			loading: 'Reading Task Scheduler…',
			enabling: 'Registering the logon task…',
			disabling: 'Removing the logon task…',
			stale: 'The task points at another executable. Turn it off and on to repoint it.',
			taskDisabled: 'The task exists but is disabled in Task Scheduler. Turn it on here to re-register it.',
			removedShortcut: 'The old Startup-folder shortcut was removed; only the scheduled task remains.',
			notFound: 'The auto-start service is not ready. Restart the DSH desktop app and try again.',
			failed: 'Could not read the auto-start state.',
			readFailed: 'Task Scheduler reported: ',
			failedAction: 'The Task Scheduler change did not complete.',
		};

		/** Simplified Chinese copy, checked against the English keys. */
		const zh = {
			nav: '开机自启',
			title: '开机自启',
			intro:
				'随 Windows 登录自动启动 DSH 桌面端。应用会在任务计划程序里注册一条登录任务，而不是往启动文件夹放快捷方式；开启时还会移除旧的快捷方式。',
			rowTitle: '登录时启动',
			rowOn: '已注册为任务计划程序的登录任务',
			rowOff: '当前没有注册登录任务。',
			rowDelay: '，登录后延迟 ',
			rowDelayUnit: ' 秒启动。',
			rowImmediate: '，登录后立即启动。',
			unavailable: '开机自启开关仅 Windows 可用。',
			unknown: '读不到任务计划程序，当前状态未知。',
			task: '任务',
			target: '任务目标',
			currentProgram: '当前程序',
			state: '状态',
			stateReady: '已就绪',
			stateRunning: '运行中',
			stateDisabled: '已禁用',
			stateUnknown: '未知',
			refresh: '重新读取',
			refreshing: '正在读取…',
			loading: '正在读取任务计划程序…',
			enabling: '正在注册登录任务…',
			disabling: '正在删除登录任务…',
			stale: '任务指向了别的程序路径，关闭再开启一次即可修正。',
			taskDisabled: '任务存在但在任务计划程序里被禁用了，在这里打开开关即可重新注册。',
			removedShortcut: '已移除旧的启动文件夹快捷方式，现在只剩任务计划程序这一条。',
			notFound: '开机自启服务未就绪，请重启 DSH 桌面端后重试。',
			failed: '读取开机自启状态失败。',
			readFailed: '任务计划程序报告：',
			failedAction: '任务计划程序操作没有完成。',
		};

		/** Stylesheet for the page, keyed under this plugin's prefix. */
		const STYLE_ID = 'dsh-autostart-style';
		const STYLE_TEXT = [
			'.dsh-autostart__section{display:flex;flex-direction:column;gap:12px;max-width:720px;color:var(--dsw-alias-label-primary)}',
			'.dsh-autostart__title{margin:0;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary)}',
			'.dsh-autostart__intro{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-tertiary)}',
			'.dsh-autostart__card{margin-top:4px;border:0.5px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:var(--dsw-radius-xl);padding:0 14px 14px;display:flex;flex-direction:column}',
			'.dsh-autostart__row{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:16px 0;border-bottom:0.5px solid var(--dsw-alias-border-l2)}',
			'.dsh-autostart__rowText{min-width:0}',
			'.dsh-autostart__rowTitle{font-size:14px;line-height:20px}',
			'.dsh-autostart__rowDesc{margin-top:4px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}',
			'.dsh-autostart__facts{display:flex;flex-direction:column;gap:4px;padding-top:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
			'.dsh-autostart__fact{display:flex;gap:8px;min-width:0}',
			'.dsh-autostart__factKey{flex:0 0 auto;color:var(--dsw-alias-label-tertiary)}',
			'.dsh-autostart__factValue{min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}',
			'.dsh-autostart__mono{font-family:var(--dsw-font-markdown-code-font-family)}',
			'.dsh-autostart__error{margin-top:10px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
			'.dsh-autostart__warn{margin-top:10px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-warn-label)}',
			'.dsh-autostart__notice{margin-top:10px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary)}',
			'.dsh-autostart__foot{display:flex;align-items:center;gap:12px;margin-top:12px}',
			'.dsh-autostart__link{appearance:none;padding:0;border:0;background:transparent;color:var(--dsw-alias-link);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer;border-radius:2px}',
			'.dsh-autostart__link:disabled{cursor:default;opacity:.5}',
			'.dsh-autostart__link:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
			'.dsh-autostart__switch{appearance:none;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3);cursor:pointer}',
			'.dsh-autostart__switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}',
			'.dsh-autostart__switch:disabled{cursor:default;opacity:.5}',
			'.dsh-autostart__switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
			'.dsh-autostart__thumb{display:block;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-primary-foreground);transition:transform .12s ease}',
			'.dsh-autostart__switch[aria-checked="false"] .dsh-autostart__thumb{background:var(--dsw-alias-switch-thumb)}',
			'.dsh-autostart__switch[aria-checked="true"] .dsh-autostart__thumb{transform:translate(16px)}',
			'@media (prefers-reduced-motion: reduce){.dsh-autostart__thumb{transition:none}}',
		].join('');

		/** Install the page stylesheet and hand back its disposer. */
		function installStyles() {
			const previous = document.getElementById(STYLE_ID);
			if (previous !== null) previous.remove();
			const style = document.createElement('style');
			style.id = STYLE_ID;
			style.textContent = STYLE_TEXT;
			document.head.appendChild(style);
			return () => {
				style.remove();
			};
		}

		/**
		 * Read the host snapshot.
		 * @returns the parsed snapshot.
		 */
		async function readStatus() {
			const response = await fetch(STATUS_PATH, {
				signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
				headers: { accept: 'application/json' },
			});
			// A 404 means the host half is not loaded (yet), which the page words
			// differently from a transport failure.
			if (response.status === 404) throw new Error('host-route-missing');
			if (!response.ok) throw new Error('status ' + response.status);
			return response.json();
		}

		/**
		 * Post one switch action.
		 * @param path - the enable or disable route.
		 * @returns the fresh snapshot the host answered with.
		 */
		async function postAction(path) {
			const response = await fetch(path, {
				method: 'POST',
				signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
				headers: { accept: 'application/json' },
			});
			const body = await response.json().catch(() => null);
			if (!response.ok || body === null || body.ok === false) {
				throw new Error((body && body.error) || 'HTTP ' + response.status);
			}
			return body;
		}

		/** Human-readable text for anything thrown above. */
		function messageOf(reason) {
			if (reason instanceof Error) return reason.message;
			return String(reason);
		}

		/** Localized task-state label; unknown states pass through unchanged. */
		function taskStateLabel(taskState, t) {
			if (taskState === 'Ready') return t('stateReady');
			if (taskState === 'Running') return t('stateRunning');
			if (taskState === 'Disabled') return t('stateDisabled');
			if (typeof taskState === 'string' && taskState.length > 0) return taskState;
			return t('stateUnknown');
		}

		/**
		 * The settings page.
		 * @param props - section props plus this plugin's locale reader.
		 * @returns the page element tree.
		 */
		function AutostartSection(props) {
			const t = props.t;
			const [snap, setSnap] = React.useState(null);
			const [error, setError] = React.useState(null);
			const [notice, setNotice] = React.useState(null);
			const [pending, setPending] = React.useState(null);

			const describeFailure = React.useCallback(
				(reason) =>
					messageOf(reason) === 'host-route-missing'
						? t('notFound')
						: t('failed') + ' ' + messageOf(reason),
				[t],
			);

			React.useEffect(() => {
				let alive = true;
				readStatus()
					.then((value) => {
						if (alive) setSnap(value);
					})
					.catch((reason) => {
						if (alive) setError(describeFailure(reason));
					});
				return () => {
					alive = false;
				};
			}, [describeFailure]);

			/** Re-read the host state without discarding a reported failure. */
			const refresh = React.useCallback(() => {
				setPending('refresh');
				setNotice(null);
				return readStatus()
					.then((value) => {
						setSnap(value);
					})
					.catch((reason) => {
						setError(describeFailure(reason));
					})
					.finally(() => {
						setPending(null);
					});
			}, [describeFailure]);

			const toggle = React.useCallback(() => {
				if (pending !== null) return;
				const currentlyOn = Boolean(
					snap && snap.ok !== false && snap.enabled === true && snap.taskState !== 'Disabled',
				);
				const next = !currentlyOn;
				setPending(next ? 'enable' : 'disable');
				setError(null);
				setNotice(null);
				postAction(next ? ENABLE_PATH : DISABLE_PATH)
					.then((value) => {
						setSnap(value);
						if (next && value.removedStartupShortcut === true) setNotice(t('removedShortcut'));
					})
					.catch((reason) => {
						setError(t('failedAction') + ' ' + messageOf(reason));
						// Refresh the snapshot only: the failure stays on screen.
						return readStatus()
							.then((value) => setSnap(value))
							.catch(() => undefined);
					})
					.finally(() => {
						setPending(null);
					});
			}, [pending, snap, t]);

			const unsupported = Boolean(snap && snap.supported === false);
			const readError =
				snap && !unsupported && typeof snap.error === 'string' && snap.error.length > 0
					? snap.error
					: null;
			const phase = snap === null ? 'loading' : unsupported ? 'unsupported' : readError !== null ? 'error' : 'ready';
			const registered = phase === 'ready' && snap.enabled === true;
			const disabledTask = registered && snap.taskState === 'Disabled';
			const on = registered && !disabledTask;
			const stale = on && snap.commandMatches === false;
			const delay = snap && Number.isFinite(snap.delaySeconds) ? snap.delaySeconds : 0;

			let description;
			if (pending === 'enable') description = t('enabling');
			else if (pending === 'disable') description = t('disabling');
			else if (pending === 'refresh') description = t('loading');
			else if (phase === 'loading') description = error !== null ? t('unknown') : t('loading');
			else if (phase === 'unsupported') description = t('unavailable');
			else if (phase === 'error') description = t('unknown');
			else if (disabledTask) description = t('taskDisabled');
			else if (registered) {
				description = t('rowOn');
				description +=
					delay > 0 ? t('rowDelay') + String(delay) + t('rowDelayUnit') : t('rowImmediate');
			} else description = t('rowOff');

			const taskName = snap && typeof snap.taskName === 'string' ? snap.taskName : '';
			const taskTarget =
				snap && typeof snap.command === 'string' && snap.command.length > 0
					? snap.command
					: snap && typeof snap.currentExe === 'string'
						? snap.currentExe
						: '';
			const currentExe = snap && typeof snap.currentExe === 'string' ? snap.currentExe : '';
			const taskState = snap && typeof snap.taskState === 'string' ? snap.taskState : '';

			const facts = [];
			if (phase === 'ready' && registered) {
				facts.push(
					h(
						'div',
						{ className: 'dsh-autostart__fact', key: 'task' },
						h('span', { className: 'dsh-autostart__factKey' }, t('task')),
						h('span', { className: 'dsh-autostart__factValue' }, taskName || '—'),
					),
				);
				facts.push(
					h(
						'div',
						{ className: 'dsh-autostart__fact', key: 'state' },
						h('span', { className: 'dsh-autostart__factKey' }, t('state')),
						h('span', { className: 'dsh-autostart__factValue' }, taskStateLabel(taskState, t)),
					),
				);
				facts.push(
					h(
						'div',
						{ className: 'dsh-autostart__fact', key: 'target' },
						h('span', { className: 'dsh-autostart__factKey' }, t('target')),
						h(
							'span',
							{
								className: 'dsh-autostart__factValue dsh-autostart__mono',
								title: taskTarget,
							},
							taskTarget || '—',
						),
					),
				);
				if (stale) {
					facts.push(
						h(
							'div',
							{ className: 'dsh-autostart__fact', key: 'current' },
							h('span', { className: 'dsh-autostart__factKey' }, t('currentProgram')),
							h(
								'span',
								{
									className: 'dsh-autostart__factValue dsh-autostart__mono',
									title: currentExe,
								},
								currentExe || '—',
							),
						),
					);
				}
			}

			const switchDisabled = pending !== null || phase !== 'ready';

			return h(
				'div',
				{ className: 'dsh-autostart__section', 'data-dsh-autostart': '' },
				h('h2', { className: 'dsh-autostart__title' }, t('title')),
				h('p', { className: 'dsh-autostart__intro' }, t('intro')),
				h(
					'div',
					{ className: 'dsh-autostart__card', 'aria-busy': pending !== null ? 'true' : 'false' },
					h(
						'div',
						{ className: 'dsh-autostart__row' },
						h(
							'div',
							{ className: 'dsh-autostart__rowText' },
							h('div', { className: 'dsh-autostart__rowTitle' }, t('rowTitle')),
							h(
								'div',
								{
									id: DESCRIPTION_ID,
									className: 'dsh-autostart__rowDesc',
									'aria-live': 'polite',
								},
								description,
							),
						),
						h(
							'button',
							{
								type: 'button',
								role: 'switch',
								className: 'dsh-autostart__switch',
								'aria-checked': on,
								'aria-label': t('rowTitle'),
								'aria-describedby': DESCRIPTION_ID,
								disabled: switchDisabled,
								onClick: toggle,
							},
							h('span', { className: 'dsh-autostart__thumb', 'aria-hidden': true }),
						),
					),
					facts.length > 0 ? h('div', { className: 'dsh-autostart__facts' }, facts) : null,
					stale
						? h('div', { className: 'dsh-autostart__warn', role: 'status' }, t('stale'))
						: null,
					readError !== null
						? h(
								'div',
								{ className: 'dsh-autostart__warn', role: 'status' },
								t('readFailed') + readError,
							)
						: null,
					notice !== null
						? h('div', { className: 'dsh-autostart__notice', role: 'status' }, notice)
						: null,
					error !== null ? h('div', { className: 'dsh-autostart__error', role: 'alert' }, error) : null,
					h(
						'div',
						{ className: 'dsh-autostart__foot' },
						h(
							'button',
							{
								type: 'button',
								className: 'dsh-autostart__link',
								onClick: refresh,
								disabled: pending !== null,
							},
							pending === 'refresh' ? t('refreshing') : t('refresh'),
						),
					),
				),
			);
		}

		return {
			inject: ['slots', 'locale'],
			apply(ctx) {
				const t = ctx.locale.bind(NS);
				ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-autostart: locale dictionaries');
				ctx.effect(() => installStyles(), 'dsh-autostart: page stylesheet');

				ctx.slots.inject('settings.section', () => {
					try {
						const unregister = ctx.slots.register(
							{
								name: 'settings.section',
								id: SECTION_ID,
								order: 56,
								label: () => t('nav'),
								locale: NS,
								inject: () => ({ t }),
							},
							AutostartSection,
						);
						return () => {
							unregister();
						};
					} catch {
						// A shell without a settings panel leaves the plugin inert.
						return () => {};
					}
				});
			},
		};
	},
});
