# Logon auto-start

Adds **Settings → Logon auto-start**: one switch that controls whether the DSH
desktop app starts when you sign in to Windows.

## What it does

- Switch on: registers a **logon-triggered** task in Task Scheduler that points
  at the running `DeepSeek Harness.exe` and starts it after the configured delay.
- Switch off: unregisters that task.
- The page shows what Task Scheduler actually holds — the plugin re-reads the
  task on every load and on **Read again** instead of caching its own copy, so
  changes made in the Task Scheduler UI show up when you ask for them. When the
  task cannot be read, the page says the state is unknown instead of drawing the
  switch as off.
- The page lists the task name, its state, and the target executable, and warns
  when the task points at a different executable (for example after the app was
  moved); turning the switch off and on repoints it.

## Why Task Scheduler

The earlier approach dropped a `.lnk` into the Startup folder. Task Scheduler
makes the entry visible and auditable, supports a delay so startup waits until
the disk and network are less busy, and replaces the old task when the switch is
used again, so a moved installation is one toggle away.

Turning the switch on also deletes the old
`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\DeepSeek Harness.lnk`
so only one mechanism starts the app. Turning the switch off does **not**
restore that shortcut.

## Configuration

Edit the plugin row in **your profile's** `cordis.patch.yml`
(`$DSH_HOME/profiles/<profile>/cordis.patch.yml`), overriding the row by id:

```yaml
- id: autostart
  name: dsh-autostart
  config:
    taskName: DeepSeek Harness   # task name shown in Task Scheduler
    delaySeconds: 30             # wait after sign-in; 0 starts immediately
```

The delay is written when the task is registered, so toggle the switch off and
on after changing it.

## Limits

- Windows only. The switch is disabled elsewhere with the reason shown.
- The task is registered for the current account and needs no administrator
  rights, which also means the app cannot start before you sign in — intended,
  since the desktop app is a GUI program that needs a user session.
- The app is single-instance: if it is already running, the task's launch just
  brings the existing window forward instead of starting a second backend.
- Beyond that task (stored in Task Scheduler) and the Startup shortcut above,
  the plugin writes nothing; turning the switch off removes the task.
