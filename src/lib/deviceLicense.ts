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

export function buildWindowsDesktopUrl(appUrl: string): string {
  const safeUrl = appUrl.replace(/[\r\n]/g, '').trim() || 'https://clairmedecine.medded.dz';
  return ['[InternetShortcut]', 'URL=' + safeUrl, 'IconIndex=0', ''].join('\r\n');
}

export function buildWindowsLauncherPs1(params: {
  appUrl: string;
  licenseKey: string;
  clinicName: string;
}): string {
  const safeUrl = params.appUrl.replace(/['"`\r\n]/g, '').trim();
  const safeKey = params.licenseKey.replace(/[^a-zA-Z0-9-]/g, '').trim() || 'CMDZ-DEMO-2026-0001';
  const safeClinic = params.clinicName.replace(/['"`\r\n]/g, ' ').trim() || 'Cabinet ClairMedecine.Medded.dz';
  const lines = [
    '# Lanceur securise ClairMedecine.Medded.dz - Protection materielle mono-poste',
    '# Genere pour : ' + safeClinic + ' | Licence : ' + safeKey,
    'Add-Type -AssemblyName System.Windows.Forms',
    "$ErrorActionPreference = 'Stop'",
    '',
    "$InstallDir = Join-Path $env:LOCALAPPDATA 'ClairMedecineMeddedDz'",
    "$LockFile = Join-Path $InstallDir 'machine.lock'",
    "$AppUrl = '" + safeUrl + "'",
    "$LicenseKey = '" + safeKey + "'",
    '',
    'try {',
    '  if (-not (Test-Path $LockFile)) {',
    '    $msg = "Installation non validee sur cet ordinateur. Lancez Installer_ClairMedecine_Medded.bat."',
    '    [System.Windows.Forms.MessageBox]::Show($msg, "ClairMedecine.Medded.dz", 0, 16) | Out-Null',
    '    exit 1',
    '  }',
    '  $guid = (Get-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Cryptography" -Name MachineGuid).MachineGuid',
    '  $expected = "$guid|$LicenseKey"',
    '  $stored = (Get-Content $LockFile -Raw).Trim()',
    '  if ($stored -ne $expected) {',
    '    $msg = "COPIE NON AUTORISEE ! Cette licence est verrouillee sur le PC d origine."',
    '    [System.Windows.Forms.MessageBox]::Show($msg, "ClairMedecine.Medded.dz - Bloque", 0, 16) | Out-Null',
    '    exit 2',
    '  }',
    '  $edge = @("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe","C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1',
    '  $chrome = @("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe","C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1',
    '  if ($edge) { Start-Process -FilePath $edge -ArgumentList "--app=$AppUrl" }',
    '  elseif ($chrome) { Start-Process -FilePath $chrome -ArgumentList "--app=$AppUrl" }',
    '  else { Start-Process $AppUrl }',
    '} catch {',
    '  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, "ClairMedecine.Medded.dz - Erreur", 0, 16) | Out-Null',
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
  const safeUrl = params.appUrl.replace(/[^a-zA-Z0-9:/._?=&%-]/g, '').trim() || 'https://clairmedecine.medded.dz';
  const safeKey = params.licenseKey.replace(/[^a-zA-Z0-9-]/g, '').trim() || 'CMDZ-DEMO-2026-0001';
  const safeClinic = params.clinicName.replace(/[^a-zA-Z0-9 .,'_-]/g, ' ').trim() || 'Cabinet ClairMedecine.Medded.dz';

  // Pure Windows CMD: no PowerShell Base64, no ExecutionPolicy Bypass, no nested parentheses in if/else blocks.
  const lines = [
    '@echo off',
    'title Installateur ClairMedecine.Medded.dz - Mono-Cabinet',
    'color 0A',
    'cls',
    'echo ================================================================',
    'echo   INSTALLATEUR OFFICIEL ClairMedecine.Medded.dz',
    'echo   Cabinet : ' + safeClinic,
    'echo   Licence : ' + safeKey,
    'echo ================================================================',
    'echo.',
    '',
    'set "INSTALL_DIR=%LOCALAPPDATA%\\ClairMedecineMeddedDz"',
    'set "LOCK_FILE=%INSTALL_DIR%\\machine.lock"',
    'set "LAUNCHER=%USERPROFILE%\\Desktop\\ClairMedecine.Medded.dz.bat"',
    'set "SHORTCUT=%USERPROFILE%\\Desktop\\ClairMedecine.Medded.dz.url"',
    'set "APP_URL=' + safeUrl + '"',
    'set "LIC_KEY=' + safeKey + '"',
    '',
    'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
    '',
    'echo [1/4] Lecture de l identifiant unique de ce PC Windows...',
    'set "MACHINE_GUID="',
    'for /f "tokens=3" %%A in (\'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid 2^>nul ^| findstr /i "MachineGuid"\') do set "MACHINE_GUID=%%A"',
    'if "%MACHINE_GUID%"=="" set "MACHINE_GUID=%COMPUTERNAME%-%USERNAME%"',
    'echo   [OK] Identifiant PC : %MACHINE_GUID%',
    '',
    'echo [2/4] Verification / enregistrement du verrou mono-PC...',
    'if exist "%LOCK_FILE%" goto CHECK_LOCK',
    'echo %MACHINE_GUID%^|%LIC_KEY%>"%LOCK_FILE%"',
    'echo   [OK] Ce PC est maintenant enregistre comme poste autorise.',
    'goto CREATE_FILES',
    '',
    ':CHECK_LOCK',
    'set /p STORED_LOCK=<"%LOCK_FILE%"',
    'if "%STORED_LOCK%"=="%MACHINE_GUID%|%LIC_KEY%" goto LOCK_OK',
    'color 0C',
    'echo.',
    'echo   [ERREUR] COPIE NON AUTORISEE DETECTEE !',
    'echo   Cette licence est verrouillee sur un autre ordinateur.',
    'echo.',
    'pause',
    'exit /b 2',
    '',
    ':LOCK_OK',
    'echo   [OK] Verrou valide sur ce poste d origine.',
    '',
    ':CREATE_FILES',
    'echo [3/4] Creation du raccourci sur le Bureau...',
    'echo [InternetShortcut]>"%SHORTCUT%"',
    'echo URL=%APP_URL%>>"%SHORTCUT%"',
    '',
    'echo @echo off>"%LAUNCHER%"',
    'echo title ClairMedecine.Medded.dz>>"%LAUNCHER%"',
    'echo set "LOCK_FILE=%INSTALL_DIR%\\machine.lock">>"%LAUNCHER%"',
    'echo set "LIC_KEY=%LIC_KEY%">>"%LAUNCHER%"',
    'echo set "APP_URL=%APP_URL%">>"%LAUNCHER%"',
    'echo set "MG=">>"%LAUNCHER%"',
    'echo for /f "tokens=3" %%%%A in (\'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid 2^^^>nul ^^^| findstr /i "MachineGuid"\') do set "MG=%%%%A">>"%LAUNCHER%"',
    'echo if "%%MG%%"=="" set "MG=%%COMPUTERNAME%%-%%USERNAME%%">>"%LAUNCHER%"',
    'echo if not exist "%%LOCK_FILE%%" goto DENY>>"%LAUNCHER%"',
    'echo set /p ST=^<"%%LOCK_FILE%%">>"%LAUNCHER%"',
    'echo if "%%ST%%"=="%%MG%%^|%%LIC_KEY%%" goto OPENAPP>>"%LAUNCHER%"',
    'echo :DENY>>"%LAUNCHER%"',
    'echo color 0C>>"%LAUNCHER%"',
    'echo echo COPIE NON AUTORISEE - Licence verrouillee sur le PC d origine.>>"%LAUNCHER%"',
    'echo pause>>"%LAUNCHER%"',
    'echo exit /b 2>>"%LAUNCHER%"',
    'echo :OPENAPP>>"%LAUNCHER%"',
    'echo if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --app="%%APP_URL%%" ^& exit /b 0>>"%LAUNCHER%"',
    'echo if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --app="%%APP_URL%%" ^& exit /b 0>>"%LAUNCHER%"',
    'echo if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --app="%%APP_URL%%" ^& exit /b 0>>"%LAUNCHER%"',
    'echo if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --app="%%APP_URL%%" ^& exit /b 0>>"%LAUNCHER%"',
    'echo start "" "%%APP_URL%%">>"%LAUNCHER%"',
    'echo   [OK] Lanceur et raccourci crees sur le Bureau.',
    '',
    'echo [4/4] Ouverture de ClairMedecine.Medded.dz...',
    'if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" goto RUN_EDGE86',
    'if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" goto RUN_EDGE64',
    'if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" goto RUN_CHROME64',
    'if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" goto RUN_CHROME86',
    'start "" "%APP_URL%"',
    'goto DONE',
    '',
    ':RUN_EDGE86',
    'start "" "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%"',
    'goto DONE',
    ':RUN_EDGE64',
    'start "" "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%"',
    'goto DONE',
    ':RUN_CHROME64',
    'start "" "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%"',
    'goto DONE',
    ':RUN_CHROME86',
    'start "" "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%"',
    '',
    ':DONE',
    'echo.',
    'echo ================================================================',
    'echo   [SUCCES] Installation terminee et verrouillee sur CE PC !',
    'echo   Un raccourci ClairMedecine.Medded.dz est sur votre Bureau.',
    'echo ================================================================',
    'echo.',
    'pause',
  ];
  return lines.join('\r\n') + '\r\n';
}
