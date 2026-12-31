import { sha256Hex } from './clinicUtils';

const LOCAL_TOKEN_KEY = 'clairmed_dz_install_token_v1';
const LICENSE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ADMIN_EMAIL = 'mahfoudhberbara@gmail.com';

export const ALGERIAN_WILAYAS = [
  '16 - Alger',
  '31 - Oran',
  '25 - Constantine',
  '23 - Annaba',
  '09 - Blida',
  '19 - Sétif',
  '15 - Tizi Ouzou',
  '06 - Béjaïa',
  '05 - Batna',
  '13 - Tlemcen',
  '21 - Skikda',
  '02 - Chlef',
  '07 - Biskra',
  '17 - Djelfa',
  '27 - Mostaganem',
  '29 - Mascara',
  '35 - Boumerdès',
  '42 - Tipaza',
  '30 - Ouargla',
  '47 - Ghardaïa',
  '26 - Médéa',
  '10 - Bouira',
  '18 - Jijel',
  '24 - Guelma',
  '04 - Oum El Bouaghi',
  '28 - M’Sila',
  '34 - Bordj Bou Arréridj',
  '22 - Sidi Bel Abbès',
  '14 - Tiaret',
  '38 - Tissemsilt',
  '01 - Adrar',
  '11 - Tamanrasset',
];

export function generateLicenseKey(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, (b) => LICENSE_CHARSET[b % LICENSE_CHARSET.length]);
  return `CMDZ-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function isValidLicenseFormat(key: string): boolean {
  return /^CMDZ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(key.trim().toUpperCase());
}

export function getOrCreateLocalInstallToken(): string {
  try {
    const existing = window.localStorage.getItem(LOCAL_TOKEN_KEY);
    if (existing && existing.length >= 16) {
      return existing;
    }
    const raw =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
    window.localStorage.setItem(LOCAL_TOKEN_KEY, raw);
    return raw;
  } catch {
    return 'SESSION-ONLY-TOKEN';
  }
}

export async function computeDeviceFingerprintHash(): Promise<string> {
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  const token = getOrCreateLocalInstallToken();
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown';
    } catch {
      return 'unknown';
    }
  })();

  const components = [
    nav.platform || 'unknown',
    nav.language || 'fr',
    String(nav.hardwareConcurrency || 0),
    String(nav.deviceMemory || 0),
    String(nav.maxTouchPoints || 0),
    `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`,
    tz,
    token,
  ].join('|');

  try {
    const encoder = new TextEncoder();
    const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(components));
    const fullHex = Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    return fullHex;
  } catch {
    return await sha256Hex(components);
  }
}

export function getDeviceSummaryLabel(): string {
  const ua = window.navigator.userAgent;
  let os = 'Poste bureau';
  if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';

  let browser = 'Navigateur';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser} · ${window.screen.width}×${window.screen.height}`;
}

export function maskHash(hash?: string): string {
  if (!hash) return 'Non lié';
  if (hash.length <= 12) return hash;
  return `${hash.slice(0, 6)}••••${hash.slice(-6)}`;
}

export function buildWindowsLauncherPs1(params: {
  appUrl: string;
  licenseKey: string;
  clinicName: string;
}): string {
  const safeUrl = params.appUrl.replace(/['"`]/g, '').trim();
  const safeKey = params.licenseKey.replace(/[^a-zA-Z0-9-]/g, '').trim() || 'CMDZ-DEMO-2026-0001';
  const safeClinic = params.clinicName.replace(/['"`\r\n]/g, ' ').trim() || 'Cabinet ClairMedecine.Medded.dz';
  const lines = [
    '# Lanceur securise ClairMedecine.Medded.dz - Protection materielle mono-poste',
    '# Genere pour : ' + safeClinic + ' | Licence : ' + safeKey,
    'Add-Type -AssemblyName System.Windows.Forms',
    "$ErrorActionPreference = 'Stop'",
    '',
    "$InstallDir = Join-Path $env:LOCALAPPDATA 'ClairMedecineMeddedDz'",
    "$LockFile = Join-Path $InstallDir 'device_lock.sha256'",
    "$AppUrl = '" + safeUrl + "'",
    "$LicenseKey = '" + safeKey + "'",
    '',
    'function Get-MachineFingerprint {',
    '  $uuid = ""',
    '  try { $uuid = (Get-CimInstance -ClassName Win32_ComputerSystemProduct).UUID } catch {}',
    '  if (-not $uuid) { try { $uuid = (Get-WmiObject -Class Win32_ComputerSystemProduct).UUID } catch {} }',
    '  if (-not $uuid) { $uuid = $env:COMPUTERNAME }',
    '  $guid = ""',
    "  try { $guid = (Get-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography' -Name MachineGuid).MachineGuid } catch {}",
    '  if (-not $guid) { $guid = $env:USERNAME }',
    '  $raw = "$uuid|$guid|$LicenseKey"',
    '  $sha = [System.Security.Cryptography.SHA256]::Create()',
    '  $bytes = [System.Text.Encoding]::UTF8.GetBytes($raw)',
    '  $hashBytes = $sha.ComputeHash($bytes)',
    "  return ([System.BitConverter]::ToString($hashBytes)).Replace('-', '').ToUpper()",
    '}',
    '',
    'try {',
    '  if (-not (Test-Path $LockFile)) {',
    '    $msg = "Installation non validee sur cet ordinateur." + [Environment]::NewLine + "Veuillez executer Installer_ClairMedecine_Medded.bat sur le PC autorise du cabinet."',
    '    [System.Windows.Forms.MessageBox]::Show($msg, "ClairMedecine.Medded.dz - Acces refuse", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null',
    '    exit 1',
    '  }',
    '',
    '  $ExpectedHash = (Get-Content $LockFile -Raw).Trim().ToUpper()',
    '  $CurrentHash = Get-MachineFingerprint',
    '',
    '  if ($CurrentHash -ne $ExpectedHash) {',
    '    $msg = "COPIE NON AUTORISEE DETECTEE !" + [Environment]::NewLine + "Cette installation (licence $LicenseKey) est verrouillee exclusivement sur le poste d origine du cabinet ' + safeClinic + '." + [Environment]::NewLine + "Execution bloquee."',
    '    [System.Windows.Forms.MessageBox]::Show($msg, "ClairMedecine.Medded.dz - Verrouillage anti-copie", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Stop) | Out-Null',
    '    exit 2',
    '  }',
    '',
    '  $EdgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"',
    '  $EdgePath64 = "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"',
    '  $ChromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
    '  $ChromePath86 = "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"',
    '  $Browser = @($EdgePath, $EdgePath64, $ChromePath, $ChromePath86) | Where-Object { Test-Path $_ } | Select-Object -First 1',
    '',
    '  if ($Browser) {',
    '    Start-Process -FilePath $Browser -ArgumentList "--app=$AppUrl"',
    '  } else {',
    '    Start-Process $AppUrl',
    '  }',
    '} catch {',
    '  $errMsg = "Impossible de lancer ClairMedecine.Medded.dz : " + [Environment]::NewLine + $_.Exception.Message',
    '  [System.Windows.Forms.MessageBox]::Show($errMsg, "ClairMedecine.Medded.dz - Erreur", [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null',
    '  exit 3',
    '}',
  ];
  return lines.join('\r\n') + '\r\n';
}

export function buildWindowsInstallerBat(params: {
  appUrl: string;
  licenseKey: string;
  clinicName: string;
}): string {
  const safeKey = params.licenseKey.replace(/[^\w-]/g, '').trim() || 'CMDZ-DEMO-2026-0001';
  const safeClinic = params.clinicName.replace(/["<>|&^\r\n]/g, ' ').trim() || 'Cabinet ClairMedecine.Medded.dz';
  const ps1Content = buildWindowsLauncherPs1(params);
  let ps1Base64 = '';
  try {
    const bytes = new TextEncoder().encode(ps1Content);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    ps1Base64 = btoa(bin);
  } catch {
    ps1Base64 = '';
  }

  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'title Installateur Officiel ClairMedecine.Medded.dz - Mono-Cabinet',
    'color 0A',
    'echo ================================================================',
    'echo   INSTALLATEUR OFFICIEL ClairMedecine.Medded.dz (MONO-CABINET)',
    'echo   Cabinet : ' + safeClinic,
    'echo   Licence : ' + safeKey,
    'echo ================================================================',
    'echo.',
    '',
    'set "INSTALL_DIR=%LOCALAPPDATA%\\ClairMedecineMeddedDz"',
    'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
    '',
    'echo [1/4] Enregistrement de l empreinte materielle unique de ce PC...',
    'if exist "%INSTALL_DIR%\\device_lock.sha256" (',
    '  echo   [INFO] Verrou materiel deja present sur ce poste.',
    ') else (',
    '  powershell -NoProfile -ExecutionPolicy Bypass -Command "$u=\'\'; try{$u=(Get-CimInstance Win32_ComputerSystemProduct).UUID}catch{}; if(-not $u){$u=$env:COMPUTERNAME}; $g=\'\'; try{$g=(Get-ItemProperty \'HKLM:\\SOFTWARE\\Microsoft\\Cryptography\' -Name MachineGuid).MachineGuid}catch{}; if(-not $g){$g=$env:USERNAME}; $s=[System.Security.Cryptography.SHA256]::Create(); $h=([BitConverter]::ToString($s.ComputeHash([Text.Encoding]::UTF8.GetBytes($u+\'|\'+$g+\'|' + safeKey + '\')))).Replace(\'-\',\'\').ToUpper(); Set-Content -Path (Join-Path $env:LOCALAPPDATA \'ClairMedecineMeddedDz\\device_lock.sha256\') -Value $h -NoNewline"',
    '  if errorlevel 1 (',
    '    echo   [ERREUR] Impossible de calculer l empreinte materielle.',
    '    pause',
    '    exit /b 1',
    '  )',
    '  echo   [OK] Empreinte enregistree.',
    ')',
    '',
    'echo [2/4] Installation du lanceur protege...',
    ps1Base64
      ? 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$b=\'' + ps1Base64 + '\'; [IO.File]::WriteAllBytes((Join-Path $env:LOCALAPPDATA \'ClairMedecineMeddedDz\\Lancer_ClairMedecine_Medded.ps1\'), [Convert]::FromBase64String($b))"'
      : 'if exist "%~dp0Lancer_ClairMedecine_Medded.ps1" ( copy /Y "%~dp0Lancer_ClairMedecine_Medded.ps1" "%INSTALL_DIR%\\Lancer_ClairMedecine_Medded.ps1" >nul ) else ( echo [ERREUR] Lanceur manquant. & pause & exit /b 1 )',
    'if errorlevel 1 (',
    '  echo   [ERREUR] Impossible d ecrire le lanceur.',
    '  pause',
    '  exit /b 1',
    ')',
    'echo   [OK] Lanceur installe dans %INSTALL_DIR%.',
    '',
    'echo [3/4] Creation du raccourci Bureau ClairMedecine.Medded.dz...',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws=New-Object -ComObject WScript.Shell; $sc=$ws.CreateShortcut([Environment]::GetFolderPath(\'Desktop\')+\'\\ClairMedecine.Medded.dz.lnk\'); $sc.TargetPath=\'powershell.exe\'; $sc.Arguments=\'-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"\'+(Join-Path $env:LOCALAPPDATA \'ClairMedecineMeddedDz\\Lancer_ClairMedecine_Medded.ps1\')+\'\"\'; $sc.WorkingDirectory=Join-Path $env:LOCALAPPDATA \'ClairMedecineMeddedDz\'; $sc.Description=\'ClairMedecine.Medded.dz - Licence ' + safeKey + '\'; $sc.Save()"',
    'if errorlevel 1 (',
    '  echo   [ATTENTION] Raccourci Bureau non cree, mais le lanceur est pret.',
    ') else (',
    '  echo   [OK] Raccourci cree sur le Bureau.',
    ')',
    '',
    'echo [4/4] Demarrage de ClairMedecine.Medded.dz...',
    'start "" powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%INSTALL_DIR%\\Lancer_ClairMedecine_Medded.ps1"',
    'echo.',
    'echo [SUCCES] Installation terminee et verrouillee sur CET ordinateur.',
    'echo Utilisez l icone ClairMedecine.Medded.dz sur le Bureau pour relancer.',
    'echo.',
    'pause',
  ];
  return lines.join('\r\n') + '\r\n';
}
