import {expect, afterEach, test, vi} from "vitest";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,mkdir,writeFile,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {stubProcess} from "../support/process.mjs";

const script=fileURLToPath(new URL("../../scripts/register-chrome-native-host.ps1",import.meta.url));
const powershell=join(process.env.SystemRoot??"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
const run=promisify(execFile);
const first="a".repeat(32),second="b".repeat(32),other="c".repeat(32);
const manifest={name:"Stream Deck Media Metadata Bridge (Local)",permissions:["nativeMessaging"],background:{service_worker:"background.js"}};

afterEach(()=>vi.useRealTimers());

test("registration ignores impostor labels and requires exactly one explicitly authorized ID",{skip:process.platform!=="win32"},async()=>{
  const root=await mkdtemp(join(tmpdir(),"chrome-registration-"));
  try {
    await mkdir(join(root,"Default"));
    const prefPath=join(root,"Default","Preferences");
    const original=JSON.stringify({extensions:{settings:{[first]:{manifest,state:1},[second]:{manifest,state:1},[other]:{manifest,state:0}}}});
    await writeFile(prefPath,original);
    const args=["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script,"-ChromeUserDataDir",root,"-NodePath","does-not-exist"];
    // Exercise normal mode: fail before any host or registry write.
    await expect(run(powershell,args,{windowsHide:true})).rejects.toSatisfy(error=>error.code===2&&error.stdout.includes("Specify -ExtensionId"));
    const {stdout}=await run(powershell,[...args,"-DetectOnly","-ExtensionId",first],{windowsHide:true});
    expect(stdout.trim()).toBe(first);
    expect(await readFile(prefPath,"utf8")).toBe(original);
    for(const id of ["invalid",first+","+second,first+";whoami","A".repeat(32)]) {
      await expect(run(powershell,[...args,"-DetectOnly","-ExtensionId",id],{windowsHide:true})).rejects.toSatisfy(error=>error.code!==0);
    }
    await rm(join(root,"Default"),{recursive:true,force:true});
    const explicit=await run(powershell,[...args,"-DetectOnly","-ExtensionId",first],{windowsHide:true});
    expect(explicit.stdout.trim()).toBe(first);
  } finally {await rm(root,{recursive:true,force:true});}
});

test.each(["win32","darwin"])("%s registration runs only when requested, rejects concurrent work, and never retries automatically",async platform=>{
  const state={calls:[],kills:0};
  vi.resetModules();
  stubProcess({platform});
  vi.doMock(import("node:child_process"),()=>({
    execFile(file,args,options,callback) {
      state.calls.push({file,args,options,callback});
      return {kill(){state.kills++;}};
    }
  }));
  const {registerChromeHost,stopChromeRegistration}=await import("../../app/src/chrome/chrome-registration.ts");
  vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]});
  const logs=[],log=message=>logs.push(message);
  try {
    vi.advanceTimersByTime(120000);expect(state.calls.length, "loading the module must not register anything").toBe(0);
    for(const id of [undefined,"", "invalid",first+second]) expect((await registerChromeHost(id,log)).status).toBe("failed");
    expect(state.calls.length).toBe(0);
    const firstAttempt=registerChromeHost(first,log);
    expect(state.calls.length).toBe(1);
    const {file,args}=state.calls[0];
    if(platform==="win32"){
      expect(file).toBe(powershell);
      expect(args[args.indexOf("-ExtensionId")+1]).toBe(first);
      expect(args.at(-1)).toBe(process.execPath);
    } else {
      expect(file).toBe(process.execPath);
      expect(args).toStrictEqual([expect.stringMatching(/register-chrome-native-host-macos\.mjs$/),first]);
    }
    expect(state.calls[0].options.windowsHide).toBe(true);
    expect(state.calls[0].options.timeout).toBe(20000);
    expect((await registerChromeHost(second,log)).status, "another ID cannot share a pending authorization").toBe("failed");
    vi.advanceTimersByTime(120000);expect(state.calls.length).toBe(1);
    state.calls[0].callback({code:2});expect((await firstAttempt).status).toBe("not-found");
    vi.advanceTimersByTime(120000);expect(state.calls.length, "missing extensions do not trigger polling").toBe(1);
    const secondAttempt=registerChromeHost(first,log);expect(state.calls.length).toBe(2);
    state.calls[1].callback(null);expect((await secondAttempt).status).toBe("registered");
    vi.advanceTimersByTime(120000);expect(state.calls.length).toBe(2);
    const failedAttempt=registerChromeHost(first,log);state.calls[2].callback({code:1,message:"Access denied"});
    expect((await failedAttempt).status).toBe("failed");expect(logs.at(-1)).toMatch(/Access denied/);
    const stoppedAttempt=registerChromeHost(first,log);stopChromeRegistration();expect(state.kills).toBe(1);
    state.calls[3].callback({code:"ABORT_ERR",message:"Stopped"});expect((await stoppedAttempt).status).toBe("failed");
    vi.advanceTimersByTime(120000);expect(state.calls.length).toBe(4);
  } finally {stopChromeRegistration();vi.doUnmock(import("node:child_process"));}
});

test("registration replaces old origins with the selected ID using an isolated host and registry stub",{skip:process.platform!=="win32"},async()=>{
  const root=await mkdtemp(join(tmpdir(),"chrome-register-install-"));
  try {
    const host=join(root,"StreamDeckMediaControls","native-host");await mkdir(host,{recursive:true});
    const installedScript=join(host,"chrome-native-host.mjs");
    await writeFile(installedScript,"outdated native host");
    const installed=join(host,"dev.n7s.media_controls.json");
    const originalManifest=JSON.stringify({allowed_origins:[`chrome-extension://${first}/`,`chrome-extension://${second}/`]});
    await writeFile(installed,originalManifest);
    const harness=join(root,"register-test.ps1");
    await writeFile(harness,String.raw`param([string]$Script,[string]$Node,[string]$Id)
function Get-FileHash { throw 'Get-FileHash is unavailable in the embedded host' }
function Test-Path { param([string]$LiteralPath) if ($LiteralPath -like 'HKCU:*') { return $false }; Microsoft.PowerShell.Management\Test-Path -LiteralPath $LiteralPath }
function New-Item { param([string]$Path,[string]$ItemType,[switch]$Force) if ($Path -like 'HKCU:*') { return }; Microsoft.PowerShell.Management\New-Item -Path $Path -ItemType $ItemType -Force:$Force }
function Get-Item { param([string]$LiteralPath) if ($LiteralPath -like 'HKCU:*') { return (New-Object PSObject | Add-Member ScriptMethod GetValue { param($name) return '' } -PassThru) }; throw 'Unexpected Get-Item' }
function Set-Item { param([string]$Path,[string]$Value) if ($Path -notlike 'HKCU:*') { throw 'Unexpected Set-Item' }; [IO.File]::WriteAllText((Join-Path $env:LOCALAPPDATA 'registry-target.txt'),$Value) }
& $Script -ExtensionId $Id -NodePath $Node
`);
    const registerWith=nodePath=>run(powershell,["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",harness,"-Script",script,"-Node",nodePath,"-Id",first],{windowsHide:true,env:{...process.env,LOCALAPPDATA:root}});
    const oldNode=join(root,"node24.cmd");
    await writeFile(oldNode,"@echo off\r\necho 24\r\nexit /b 0\r\n");
    await expect(registerWith(oldNode)).rejects.toSatisfy(error=>error.code===1&&error.stderr.includes("Node.js 26 or newer is required"));
    expect(await readFile(installed,"utf8")).toBe(originalManifest);
    expect(await readFile(installedScript,"utf8")).toBe("outdated native host");
    await expect(readFile(join(root,"registry-target.txt"))).rejects.toMatchObject({code:"ENOENT"});

    await registerWith(process.execPath);
    expect(JSON.parse(await readFile(installed,"utf8")).allowed_origins).toStrictEqual([`chrome-extension://${first}/`]);
    expect(await readFile(join(root,"registry-target.txt"),"utf8")).toBe(installed);
    expect(await readFile(join(host,"chrome-native-host.mjs"),"utf8")).toBe(await readFile(new URL("../../scripts/chrome-native-host.mjs",import.meta.url),"utf8"));
    // Re-registering an already current host must also work without Get-FileHash.
    await registerWith(process.execPath);
    expect(await readFile(installedScript,"utf8")).toBe(await readFile(new URL("../../scripts/chrome-native-host.mjs",import.meta.url),"utf8"));
  } finally {await rm(root,{recursive:true,force:true});}
});
