import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const CHARGILY_SECRET_KEY = (process.env.CHARGILY_SECRET_KEY || '').trim();
const CHARGILY_MODE: 'test' | 'live' =
  process.env.CHARGILY_MODE === 'live' ? 'live' : 'test';
const CHARGILY_BASE_URL =
  CHARGILY_MODE === 'live'
    ? 'https://pay.chargily.net/api/v2'
    : 'https://pay.chargily.net/test/api/v2';

// Public Firebase web config (non-secret identifier) used to verify ID tokens via Google Identity Toolkit.
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseWebApiKey = '';
try {
  const raw = fs.readFileSync(firebaseConfigPath, 'utf8');
  const parsed = JSON.parse(raw) as { apiKey?: string };
  firebaseWebApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
} catch {
  firebaseWebApiKey = '';
}

type PlanId = 'monthly' | 'quarterly' | 'yearly';

interface PlanDefinition {
  id: PlanId;
  name: string;
  amountDzd: number;
  durationDays: number;
  description: string;
}

// Server-authoritative pricing catalog (never trust client-supplied amounts).
const PLAN_CATALOG: Record<PlanId, PlanDefinition> = {
  monthly: {
    id: 'monthly',
    name: 'Abonnement Mensuel ClairMedecine.Medded.dz',
    amountDzd: 4500,
    durationDays: 30,
    description: 'Licence mono-cabinet (1 PC) — 30 jours, support inclus.',
  },
  quarterly: {
    id: 'quarterly',
    name: 'Abonnement Trimestriel ClairMedecine.Medded.dz',
    amountDzd: 12000,
    durationDays: 90,
    description: 'Licence mono-cabinet (1 PC) — 90 jours (économie de 1 500 DA).',
  },
  yearly: {
    id: 'yearly',
    name: 'Abonnement Annuel ClairMedecine.Medded.dz',
    amountDzd: 42000,
    durationDays: 365,
    description: 'Licence mono-cabinet (1 PC) — 12 mois (2 mois offerts + installation offerte).',
  },
};

interface VerifiedUser {
  localId: string;
  email?: string;
  emailVerified: boolean;
}

interface VerifiedPaymentRecord {
  checkoutId: string;
  ownerId: string;
  planId: PlanId;
  amount: number;
  status: string;
  updatedAt: string;
}

const verifiedWebhooks = new Map<string, VerifiedPaymentRecord>();

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedUser | null> {
  const authHeader = req.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096 || !firebaseWebApiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      localId: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return null;
  }
}

function resolveAppOrigin(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  const safeProto = proto.split(',')[0].trim() === 'https' ? 'https' : 'http';
  const safeHost = host.split(',')[0].trim().replace(/[^a-zA-Z0-9.:-]/g, '');
  return `${safeProto}://${safeHost}`;
}

function isSafeChargilyCheckoutUrl(urlString: unknown): urlString is string {
  if (typeof urlString !== 'string') return false;
  try {
    const parsed = new URL(urlString);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'pay.chargily.net' || parsed.hostname.endsWith('.chargily.net') || parsed.hostname.endsWith('.chargily.com'))
    );
  } catch {
    return false;
  }
}

function verifyChargilySignature(rawBody: Buffer, signatureHeader: string, secretKey: string): boolean {
  if (!secretKey || !signatureHeader) return false;
  const computedHex = crypto.createHmac('sha256', secretKey).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(computedHex, 'utf8');
  const receivedBuf = Buffer.from(signatureHeader.trim().toLowerCase(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  // Webhook MUST receive raw bytes BEFORE express.json() parses the body.
  app.post(
    '/api/payments/chargily/webhook',
    express.raw({ type: 'application/json', limit: '256kb' }),
    (req: Request, res: Response) => {
      if (!CHARGILY_SECRET_KEY) {
        res.status(503).json({ error: 'gateway_not_configured' });
        return;
      }

      const signature = req.get('signature') || '';
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');

      if (!signature || rawBody.length === 0) {
        res.status(400).json({ error: 'missing_signature_or_body' });
        return;
      }

      if (!verifyChargilySignature(rawBody, signature, CHARGILY_SECRET_KEY)) {
        res.status(403).json({ error: 'invalid_signature' });
        return;
      }

      try {
        const event = JSON.parse(rawBody.toString('utf8')) as {
          type?: string;
          data?: {
            id?: string;
            amount?: number;
            status?: string;
            metadata?: { ownerId?: string; planId?: string };
          };
        };

        const checkout = event.data;
        if (checkout?.id && checkout.metadata?.ownerId && checkout.metadata?.planId) {
          const planId = checkout.metadata.planId as PlanId;
          if (planId in PLAN_CATALOG) {
            const expectedAmount = PLAN_CATALOG[planId].amountDzd;
            const amountOk = typeof checkout.amount === 'number' && checkout.amount >= expectedAmount;
            verifiedWebhooks.set(checkout.id, {
              checkoutId: checkout.id,
              ownerId: String(checkout.metadata.ownerId),
              planId,
              amount: Number(checkout.amount || 0),
              status: event.type === 'checkout.paid' && amountOk ? 'paid' : String(checkout.status || event.type || 'unknown'),
              updatedAt: new Date().toISOString(),
            });
          }
        }
        res.status(200).json({ received: true });
      } catch {
        res.status(400).json({ error: 'invalid_payload' });
      }
    }
  );

  // Standard JSON parser for all remaining API endpoints
  app.use('/api', express.json({ limit: '64kb' }));

  app.get('/api/payments/chargily/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(CHARGILY_SECRET_KEY),
      mode: CHARGILY_MODE,
      plans: Object.values(PLAN_CATALOG),
    });
  });

  app.post('/api/payments/chargily/checkout', async (req: Request, res: Response) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Connexion Google requise.' });
      return;
    }

    if (!CHARGILY_SECRET_KEY) {
      res.status(503).json({
        error: 'gateway_not_configured',
        message: 'La clé secrète Chargily Pay (CHARGILY_SECRET_KEY) n’est pas encore configurée sur le serveur.',
      });
      return;
    }

    const body = (req.body || {}) as {
      planId?: unknown;
      clinicName?: unknown;
      wilaya?: unknown;
      paymentMethod?: unknown;
      locale?: unknown;
    };

    const planId = typeof body.planId === 'string' ? (body.planId as PlanId) : null;
    if (!planId || !(planId in PLAN_CATALOG)) {
      res.status(400).json({ error: 'invalid_plan', message: 'Forfait invalide.' });
      return;
    }

    const plan = PLAN_CATALOG[planId];
    const clinicName =
      typeof body.clinicName === 'string' ? body.clinicName.trim().slice(0, 120) : 'Cabinet ClairMedecine.Medded.dz';
    const wilaya = typeof body.wilaya === 'string' ? body.wilaya.trim().slice(0, 60) : '';
    const paymentMethod =
      body.paymentMethod === 'edahabia' || body.paymentMethod === 'cib'
        ? body.paymentMethod
        : undefined;
    const locale = body.locale === 'ar' ? 'ar' : 'fr';

    const origin = resolveAppOrigin(req);
    const successUrl = `${origin}/?payment=success&plan=${encodeURIComponent(plan.id)}`;
    const failureUrl = `${origin}/?payment=failed&plan=${encodeURIComponent(plan.id)}`;
    const webhookEndpoint = `${origin}/api/payments/chargily/webhook`;

    const payload: Record<string, unknown> = {
      amount: plan.amountDzd,
      currency: 'dzd',
      locale,
      description: `${plan.name} — ${clinicName}`,
      success_url: successUrl,
      failure_url: failureUrl,
      webhook_endpoint: webhookEndpoint,
      metadata: {
        ownerId: user.localId,
        email: user.email || '',
        planId: plan.id,
        durationDays: plan.durationDays,
        clinicName,
        wilaya,
      },
    };
    if (paymentMethod) {
      payload.payment_method = paymentMethod;
    }

    try {
      const response = await fetch(`${CHARGILY_BASE_URL}/checkouts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${CHARGILY_SECRET_KEY}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => null)) as {
        id?: string;
        checkout_url?: string;
        message?: string;
      } | null;

      if (!response.ok || !data?.checkout_url || !isSafeChargilyCheckoutUrl(data.checkout_url)) {
        res.status(502).json({
          error: 'chargily_error',
          message: data?.message || 'Impossible de créer la session de paiement Chargily Pay.',
        });
        return;
      }

      res.json({
        checkoutId: data.id || '',
        checkoutUrl: data.checkout_url,
        planId: plan.id,
        amountDzd: plan.amountDzd,
        durationDays: plan.durationDays,
        mode: CHARGILY_MODE,
      });
    } catch {
      res.status(502).json({
        error: 'chargily_unreachable',
        message: 'Le service Chargily Pay est momentanément inaccessible.',
      });
    }
  });

  app.get('/api/payments/chargily/checkout/:id', async (req: Request, res: Response) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }

    const checkoutId = String(req.params.id || '').trim();
    if (!/^[a-zA-Z0-9_-]{8,80}$/.test(checkoutId)) {
      res.status(400).json({ error: 'invalid_checkout_id' });
      return;
    }

    // Fast path from verified webhook cache if ownership matches
    const cached = verifiedWebhooks.get(checkoutId);
    if (cached && cached.ownerId === user.localId) {
      res.json({
        checkoutId: cached.checkoutId,
        status: cached.status,
        planId: cached.planId,
        amountDzd: cached.amount,
        paid: cached.status === 'paid',
        source: 'webhook',
      });
      return;
    }

    if (!CHARGILY_SECRET_KEY) {
      res.status(503).json({ error: 'gateway_not_configured' });
      return;
    }

    try {
      const response = await fetch(`${CHARGILY_BASE_URL}/checkouts/${encodeURIComponent(checkoutId)}`, {
        headers: {
          Authorization: `Bearer ${CHARGILY_SECRET_KEY}`,
          Accept: 'application/json',
        },
      });
      if (!response.ok) {
        res.status(404).json({ error: 'checkout_not_found' });
        return;
      }
      const data = (await response.json()) as {
        id?: string;
        status?: string;
        amount?: number;
        metadata?: { ownerId?: string; planId?: string };
      };

      if (data.metadata?.ownerId !== user.localId) {
        res.status(403).json({ error: 'forbidden' });
        return;
      }

      const planId = (data.metadata?.planId || '') as PlanId;
      const expectedAmount = planId in PLAN_CATALOG ? PLAN_CATALOG[planId].amountDzd : Number.MAX_SAFE_INTEGER;
      const paid = data.status === 'paid' && Number(data.amount || 0) >= expectedAmount;

      res.json({
        checkoutId: data.id || checkoutId,
        status: data.status || 'pending',
        planId,
        amountDzd: Number(data.amount || 0),
        paid,
        source: 'api',
      });
    } catch {
      res.status(502).json({ error: 'verification_failed' });
    }
  });

  // Direct server-side downloads (work even when sandboxed iframes or Firefox restrict Blob downloads)
  app.get('/api/installer/shortcut.url', (req: Request, res: Response) => {
    const appUrl = resolveAppOrigin(req).replace(/[\r\n]/g, '');
    const content = ['[InternetShortcut]', `URL=${appUrl}`, 'IconIndex=0', ''].join('\r\n');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="ClairMedecine.Medded.dz.url"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(content, 'utf8'));
  });

  app.get('/api/installer/windows.bat', (req: Request, res: Response) => {
    const appUrl = resolveAppOrigin(req).replace(/[^a-zA-Z0-9:/._?=&%-]/g, '');
    const rawKey = typeof req.query.key === 'string' ? req.query.key : 'CMDZ-DEMO-2026-0001';
    const safeKey = rawKey.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 32) || 'CMDZ-DEMO-2026-0001';
    const rawClinic = typeof req.query.clinic === 'string' ? req.query.clinic : 'Cabinet ClairMedecine.Medded.dz';
    const safeClinic = rawClinic.replace(/[^a-zA-Z0-9 .,'_-]/g, ' ').trim().slice(0, 80) || 'Cabinet ClairMedecine.Medded.dz';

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
      'set "INSTALL_DIR=%LOCALAPPDATA%\\ClairMedecineMeddedDz"',
      'set "LOCK_FILE=%INSTALL_DIR%\\machine.lock"',
      'set "LAUNCHER=%USERPROFILE%\\Desktop\\ClairMedecine.Medded.dz.bat"',
      'set "SHORTCUT=%USERPROFILE%\\Desktop\\ClairMedecine.Medded.dz.url"',
      'set "APP_URL=' + appUrl + '"',
      'set "LIC_KEY=' + safeKey + '"',
      'if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"',
      'echo [1/4] Lecture de l identifiant unique de ce PC Windows...',
      'set "MACHINE_GUID="',
      'for /f "tokens=3" %%A in (\'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid 2^>nul ^| findstr /i "MachineGuid"\') do set "MACHINE_GUID=%%A"',
      'if "%MACHINE_GUID%"=="" set "MACHINE_GUID=%COMPUTERNAME%-%USERNAME%"',
      'echo   [OK] Identifiant PC : %MACHINE_GUID%',
      'echo [2/4] Enregistrement du verrou mono-PC...',
      'if exist "%LOCK_FILE%" goto CHECK_LOCK',
      'echo %MACHINE_GUID%^|%LIC_KEY%>"%LOCK_FILE%"',
      'echo   [OK] Ce PC est enregistre comme poste autorise.',
      'goto CREATE_FILES',
      ':CHECK_LOCK',
      'set /p STORED_LOCK=<"%LOCK_FILE%"',
      'if "%STORED_LOCK%"=="%MACHINE_GUID%|%LIC_KEY%" goto LOCK_OK',
      'color 0C',
      'echo   [ERREUR] COPIE NON AUTORISEE DETECTEE !',
      'pause',
      'exit /b 2',
      ':LOCK_OK',
      'echo   [OK] Verrou valide sur ce poste d origine.',
      ':CREATE_FILES',
      'echo [3/4] Creation du raccourci Bureau...',
      'echo [InternetShortcut]>"%SHORTCUT%"',
      'echo URL=%APP_URL%>>"%SHORTCUT%"',
      'echo [4/4] Ouverture de ClairMedecine.Medded.dz...',
      'if exist "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" goto RUN_EDGE86',
      'if exist "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe" goto RUN_EDGE64',
      'if exist "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" goto RUN_CHROME64',
      'if exist "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe" goto RUN_CHROME86',
      'start "" "%APP_URL%"',
      'goto DONE',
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
      ':DONE',
      'echo.',
      'echo [SUCCES] Installation terminee !',
      'echo Un raccourci ClairMedecine.Medded.dz a ete place sur votre Bureau.',
      'echo.',
      'pause',
    ];
    const content = lines.join('\r\n') + '\r\n';
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="Installer_ClairMedecine_Medded.bat"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(Buffer.from(content, 'utf8'));
  });

  // Serve Vite dev middleware in development or built static assets in production
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClairMedecine.Medded.dz server running on http://localhost:${PORT} (Chargily: ${CHARGILY_MODE}${CHARGILY_SECRET_KEY ? ', configured' : ', awaiting key'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
