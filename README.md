# dsh-autostart

给 DSH 桌面端加一页 **设置 → 开机自启**：控制 DSH 是否随 Windows 登录自动启动。

- 不用启动文件夹快捷方式，而是向 **任务计划程序** 注册一条登录任务（默认登录后延迟 30 秒启动），在任务计划程序里看得见、可审计。
- 关闭开关即删除该任务；页面显示的状态每次都从任务计划程序重新读取，不做缓存。
- 页面同时显示任务名、任务状态、任务实际指向的 exe；指向别的路径时会提醒，关掉再打开一次即可重新指向。
- 开启时会顺带删除旧的 `Startup\DeepSeek Harness.lnk`，避免两套机制同时拉起两个实例（关闭开关**不会**恢复它）。

> 仅 Windows。任务注册在当前用户下，不需要管理员权限，因此也不会在登录前启动。

## 要求

| 项 | 要求 |
|---|---|
| DSH | `>=0.2.0-rc.1`（插件以 `engines.dsh` 声明，安装时会检查） |
| 系统 | Windows 10 / 11（依赖任务计划程序与 `powershell.exe`） |
| Node | `>=20`（DSH 运行时自带） |

## 安装到另一台电脑

以下三种任选一种。装好后在 **设置 → 插件** 里能看到 `dsh-autostart`，页面在 **设置 → 开机自启**。

### A. 从 GitHub 仓库安装（可跟随仓库更新，需要目标机有 git）

在目标机器的 DSH 里，让智能体执行：

```
plugin_manager install_bundle target="github:<你的账号>/dsh-autostart"
```

或在 **设置 → 插件 → 添加插件** 的输入框里填同一个 spec（`github:<账号>/<仓库>`）。

### B. 从 Release 的 tarball 安装（不需要 git，最稳）

1. 在仓库的 **Releases** 里下载 `dsh-autostart-<版本>.tgz`。
2. 把它放到目标机器任意目录。
3. 让智能体执行 `install_bundle`，`target` 填该 tgz 的**绝对路径**（也可在 设置 → 插件 → 添加插件 里选择/填写该路径）。

### C. 发布到 npm 之后按包名安装

```sh
# 先删掉 package.json 里的 "private": true
npm publish
```

然后在目标机器安装 `dsh-autostart@<版本>`（registry spec）。

## 发布到 GitHub（第一次）

仓库根目录就是这个插件的目录。在 `plugins/dsh-autostart` 里：

```powershell
git init -b main
git add .
git config user.name  "你的名字"
git config user.email "you@example.com"
git commit -m "dsh-autostart 0.2.1"
git remote add origin https://github.com/<你的账号>/dsh-autostart.git
git push -u origin main
```

## 发版

1. 改 `package.json` 里的 `version` 并提交。
2. 推送 tag：

```powershell
git tag v0.2.1
git push origin v0.2.1
```

`.github/workflows/release.yml` 会在 tag 推送后自动 `npm pack`，并把打出来的 `.tgz` 挂到该 Release 上（无需额外配置 secrets，用自带的 `GITHUB_TOKEN`）。

## 配置

延迟和任务名在 **profile 的** `cordis.patch.yml`（`$DSH_HOME/profiles/<profile>/cordis.patch.yml`）里按 id 覆盖：

```yaml
- id: autostart
  name: dsh-autostart
  config:
    taskName: DeepSeek Harness   # 任务计划程序里的任务名
    delaySeconds: 30             # 登录后延迟多少秒，0 表示立即
```

延迟在注册任务时写入，改完把开关关掉再打开一次生效。

## 结构

| 路径 | 作用 |
|---|---|
| `index.js` | 宿主半边：`apply(ctx, config)`、`inject: ['webServer']`、三个 loopback 路由 |
| `lib/autostart.js` | 任务计划程序操作（`powershell.exe` + ScheduledTasks cmdlets） |
| `lib/http.js` | loopback 信任围栏与 JSON 响应 |
| `client.js` | 浏览器半边：`settings.section` 设置页 |
| `cordis.patch.yml` | 唯一一行插件配置（`taskName` / `delaySeconds`） |
| `locale/*.json` | 插件列表里的标题与描述 |
| `docs/DETAIL.*.md` | 插件详情页（中/英） |

### 为什么不用 `schtasks`

`schtasks /Create /SC ONLOGON` 在过滤后的管理员令牌下会报 `Access is denied`，而
`New-ScheduledTaskTrigger -AtLogOn -User <当前用户>` + `Register-ScheduledTask` 不需要提权就能成功，
所以所有写操作都走 `powershell.exe`。

### 宿主路由

| 路由 | 方法 | 返回 |
|---|---|---|
| `/api/dsh-autostart/status` | GET | 当前快照（`enabled`、`taskState`、`delaySeconds`、`command`、`commandMatches`、`startupShortcut`…） |
| `/api/dsh-autostart/enable` | POST | 新快照 + `removedStartupShortcut` |
| `/api/dsh-autostart/disable` | POST | 新快照 + `removedTask` |

三个路由都只接受 loopback、同源请求。

## 自测

`lib/autostart.js` 不依赖 DSH，可以直接跑：

```js
const mod = await import('./lib/autostart.js');
await mod.createLogonTask({ taskName: 'probe', exePath: process.execPath, delaySeconds: 30, user: 'DOMAIN\\user' });
await mod.readLogonTask('probe');   // { exists: true, state: 'Ready', delaySeconds: 30, ... }
await mod.deleteLogonTask('probe');
```

## 许可证

MIT，见 [LICENSE](LICENSE)。
