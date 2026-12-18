import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dir = import.meta.dirname;
const { executable, preferences } = JSON.parse(readFileSync(join(dir, 'build.json')));
const cwd = dirname(dir);
const client = spawn(join(cwd, executable), [], { cwd, detached: true, stdio: 'ignore' });
client.unref();
if (preferences['vc-double-click']) {
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -Path .\\vc-double-click.cs -ReferencedAssemblies WindowsBase,UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
    [VoiceClicks]::Run(${client.pid})
  `;
  const helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { cwd: dir, windowsHide: true, detached: true, stdio: 'ignore' });
  helper.unref();
}
