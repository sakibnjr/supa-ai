; Supa AI — Inno Setup installer script for Windows
; Build with: iscc packaging\windows\supa-ai.iss
; Requires: Inno Setup 6 (https://jrsoftware.org/isdl.php)

#define MyAppName "Supa AI"
#define MyAppVersion "2.0.0"
#define MyAppPublisher "Md Najmus Sakib Nahid"
#define MyAppURL "https://github.com/sakibnjr/supa-ai"
#define MyAppExeName "supa-ai.exe"

[Setup]
AppId={{A1B2C3D4-SUPA-AI01-2026-000000000001}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=Md Najmus Sakib Nahid
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\SupaAI
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=dist\windows\installer
OutputBaseFilename=SupaAI-Setup-{#MyAppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64
PrivilegesRequired=admin
UninstallDisplayName={#MyAppName}
VersionInfoVersion={#MyAppVersion}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop icon"; GroupDescription: "Additional icons:"; Flags: unchecked
Name: "startmenu"; Description: "Create Start Menu shortcuts"; GroupDescription: "Additional shortcuts:"; Flags: checked

[Files]
; Single-file EXEs built by build-exe.mjs (Node SEA — no Node.js install needed)
Source: "dist\windows\supa-ai.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\windows\supa-ai-web.exe"; DestDir: "{app}"; Flags: ignoreversion
; Fallback: bundled JS if EXEs not built — install Node.js based launchers
Source: "dist\cli.mjs"; DestDir: "{app}\dist"; Flags: ignoreversion; DestName: "cli.mjs"
Source: "dist\server.mjs"; DestDir: "{app}\dist"; Flags: ignoreversion; DestName: "server.mjs"
Source: "README.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
; CLI — opens in Windows Terminal
Name: "{group}\Supa AI (CLI)"; Filename: "wt.exe"; Parameters: "-d \"{app}\" \"{app}\{#MyAppExeName}\""; Comment: "Autonomous coding agent CLI"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{group}\Supa AI Web UI"; Filename: "{app}\supa-ai-web.exe"; Comment: "Web UI on http://localhost:3003"; IconFilename: "{app}\supa-ai-web.exe"
Name: "{group}\README"; Filename: "{app}\README.md"
Name: "{commondesktop}\Supa AI (CLI)"; Filename: "wt.exe"; Parameters: "-d \"{app}\" \"{app}\{#MyAppExeName}\""; Tasks: desktopicon
Name: "{commondesktop}\Supa AI Web UI"; Filename: "{app}\supa-ai-web.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\supa-ai-web.exe"; Description: "Launch Supa AI Web UI now"; Flags: nowait postinstall skipifsilent

[Code]
// Check for Node.js — warn if missing (only needed if using .mjs fallback)
function IsNodeInstalled(): Boolean;
var
  ResultCode: Integer;
begin
  Result = Exec('node', '--version', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := (ResultCode = 0);
end;

function InitializeWizard(): Boolean;
begin
  Result := True;
  if not IsNodeInstalled() then
    if MsgBox('Node.js was not detected. The bundled supa-ai.exe works without Node.js, ' +
              'but the .mjs fallback scripts need it. Install Node.js 22+ from nodejs.org?', mbConfirmation, MB_YESNO) = IDYES then
      ShellExec('open', 'https://nodejs.org/', '', '', SW_SHOW, ewNoWait, ResultCode);
end;

[Registry]
; Add supa-ai to PATH so it can be run from any terminal
Root: HKLM; Subkey: "SYSTEM\CurrentControlSet\Control\Session Manager\Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}"; Flags: preservestringtype
