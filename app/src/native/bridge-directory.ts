import {execFileSync} from "node:child_process";
import {chmodSync, existsSync, mkdirSync} from "node:fs";
import {join} from "node:path";

export function runBridgePowerShell(script: string, env: NodeJS.ProcessEnv) {
  execFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", script],
    {windowsHide: true, timeout: 10000, stdio: "pipe", env: {...process.env, ...env}});
}

export function protectBridgeDirectory(directory: string, files: string[]) {
  mkdirSync(directory, {recursive: true, mode: 0o700});
  if (process.platform === "win32") {
    const script = `$ErrorActionPreference='Stop'
      $user=[Security.Principal.WindowsIdentity]::GetCurrent().User
      $system=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
      $acl=New-Object Security.AccessControl.DirectorySecurity
      $acl.SetAccessRuleProtection($true,$false)
      foreach($identity in @($user,$system)) {
        $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
      }
      [IO.Directory]::SetAccessControl($env:SDMC_PRIVATE_DIR,$acl)
      $fileAcl=New-Object Security.AccessControl.FileSecurity
      $fileAcl.SetAccessRuleProtection($true,$false)
      foreach($identity in @($user,$system)) {
        $fileAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($identity,'FullControl','Allow')))
      }
      foreach($file in (ConvertFrom-Json -InputObject $env:SDMC_PRIVATE_FILES)) {
        if([IO.File]::Exists($file)) {[IO.File]::SetAccessControl($file,$fileAcl)}
      }`;
    runBridgePowerShell(script, {SDMC_PRIVATE_DIR: directory, SDMC_PRIVATE_FILES: JSON.stringify(files)});
  } else {
    chmodSync(directory, 0o700);
    for (const file of files) if (existsSync(file)) chmodSync(file, 0o600);
  }
}
