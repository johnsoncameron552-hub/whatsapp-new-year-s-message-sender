import { spawn } from 'node:child_process'

const COMMANDS = {
  darwin: ['caffeinate', ['-i', '-s', '-w', String(process.pid)]],
  // ES_CONTINUOUS | ES_SYSTEM_REQUIRED, renewed until this app is gone.
  win32: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $k = Add-Type -PassThru -Name Awake -Namespace Nye -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
    while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { [void]$k::SetThreadExecutionState(2147483649); Start-Sleep 30 }`]],
  linux: ['systemd-inhibit', ['--what=idle:sleep', '--who=Midnight Toast', '--why=Messages are waiting', 'sleep', 'infinity']]
}

let child

/** Stop the computer from dozing off by itself. Closing a laptop lid still puts it to sleep. */
export function keepAwake(on) {
  if (on && !child && COMMANDS[process.platform]) {
    const [cmd, args] = COMMANDS[process.platform]
    const started = spawn(cmd, args, { stdio: 'ignore', windowsHide: true })
    child = started
    started.on('error', () => {}) // not available here; the page tells people to keep it on anyway
  } else if (!on && child) {
    child.kill()
    child = undefined
  }
}
process.on('exit', () => child?.kill())
