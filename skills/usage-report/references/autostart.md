# Starting the live dashboard automatically

The server is one Node process: `node <skill>/scripts/usage-live.mjs` (Node 18+). It binds `127.0.0.1:3847` by default. Replace `<skill>` below with the folder this skill was installed to, for example `~/.claude/skills/usage-report`.

Settings that should survive restarts go in the config file instead of flags:

| OS | Config file |
|---|---|
| Windows | `%APPDATA%\usage-report\config.json` |
| macOS | `~/Library/Application Support/usage-report/config.json` |
| Linux | `$XDG_CONFIG_HOME/usage-report/config.json` (default `~/.config/...`) |

```json
{ "port": 3847, "repos": ["/path/to/repo-a", "/path/to/repo-b"], "projectsDir": null }
```

## Windows (Task Scheduler, no admin)

The bundled installer registers a logon task plus a Startup-folder fallback and starts a small watchdog that restarts the server if it exits:

```powershell
powershell -ExecutionPolicy Bypass -File "<skill>\scripts\windows\install-autostart.ps1" -Repos @("C:\path\to\repo")
powershell -ExecutionPolicy Bypass -File "<skill>\scripts\windows\uninstall-autostart.ps1"
```

Logs: `%LOCALAPPDATA%\usage-report\usage-live.log`. Without the watchdog, a plain task works too:

```powershell
schtasks /Create /TN "usage-live" /SC ONLOGON /TR "\"<path to node.exe>\" \"<skill>\scripts\usage-live.mjs\""
```

## macOS (launchd)

Save as `~/Library/LaunchAgents/dev.usage-report.live.plist` (use absolute paths; `which node` shows the Node path):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>dev.usage-report.live</string>
  <key>ProgramArguments</key><array>
    <string>/usr/local/bin/node</string>
    <string>/ABSOLUTE/PATH/TO/usage-report/scripts/usage-live.mjs</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/usage-live.log</string>
  <key>StandardErrorPath</key><string>/tmp/usage-live.log</string>
</dict></plist>
```

```bash
launchctl load -w ~/Library/LaunchAgents/dev.usage-report.live.plist     # start + enable
launchctl unload -w ~/Library/LaunchAgents/dev.usage-report.live.plist   # stop + disable
```

## Linux (systemd user service)

Save as `~/.config/systemd/user/usage-live.service`:

```ini
[Unit]
Description=usage-report live dashboard (127.0.0.1:3847)

[Service]
ExecStart=/usr/bin/env node %h/.claude/skills/usage-report/scripts/usage-live.mjs
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now usage-live
journalctl --user -u usage-live -f        # logs
```

## Security notes

- Keep the default `--host 127.0.0.1`. Requests with a Host header other than `localhost`, `127.0.0.1` or `[::1]` get HTTP 403 (DNS-rebinding guard).
- If you really need LAN access, bind `--host 0.0.0.0` and add `--allow-host <name>`; anyone who can reach the port can read your usage numbers and the Markdown docs of watched repos.
