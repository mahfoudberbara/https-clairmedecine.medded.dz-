import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  CreditCard,
  Check,
  ExternalLink,
  ShieldCheck,
  Copy,
  AlertTriangle,
  Landmark,
  Sparkles,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import type { CabinetLicense } from '../types';
import { formatCurrency } from '../lib/clinicUtils';
import { ALGERIAN_WILAYAS } from '../lib/deviceLicense';

type PlanId = 'monthly' | 'quarterly' | 'yearly';

interface PlanCard {
  id: PlanId;
  title: string;
  badge?: string;
  priceDzd: number;
  periodLabel: string;
  monthlyEquivalent: string;
  savingsLabel?: string;
  recommended?: boolean;
  features: string[];
}

const PLANS: PlanCard[] = [
  {
    id: 'monthly',
    title: 'Mensuel',
    priceDzd: 4500,
    periodLabel: '/ mois',
    monthlyEquivalent: 'Soit 4 500 DA / mois',
    features: [
      'Licence mono-cabinet (1 PC verrouillé)',
      'Dossiers DMP, Agenda & Ordonnances CNOM',
      'Facturation DZD (CNAS / CASNOS / Chifa)',
      'Téléconsultation & rappels SMS (+213)',
      'Mises à jour incluses & support standard',
    ],
  },
  {
    id: 'yearly',
    title: 'Annuel',
    badge: 'Recommandé · 2 mois offerts',
    priceDzd: 42000,
    periodLabel: '/ an',
    monthlyEquivalent: 'Soit 3 500 DA / mois',
    savingsLabel: 'Économisez 12 000 DA par an',
    recommended: true,
    features: [
      'Tout le forfait Mensuel pendant 12 mois',
      'Installation & activation à distance offertes',
      'Sauvegardes cloud Firebase prioritaires',
      '1 transfert de PC gratuit en cas de panne',
      'Support prioritaire 7j/7 (téléphone / WhatsApp)',
    ],
  },
  {
    id: 'quarterly',
    title: 'Trimestriel',
    priceDzd: 12000,
    periodLabel: '/ 3 mois',
    monthlyEquivalent: 'Soit 4 000 DA / mois',
    savingsLabel: 'Économisez 1 500 DA',
    features: [
      'Licence mono-cabinet (1 PC verrouillé)',
      'Idéal pour démarrer sans engagement annuel',
      'Dossiers DMP, Agenda & Facturation DZD',
      'Mises à jour incluses',
      'Support standard inclus',
    ],
  },
];

interface GatewayStatus {
  configured: boolean;
  mode: 'test' | 'live';
}

interface ActiveCheckout {
  checkoutId: string;
  checkoutUrl: string;
  planId: PlanId;
  amountDzd: number;
  mode: 'test' | 'live';
}

interface VerificationState {
  checked: boolean;
  paid: boolean;
  status: string;
  amountDzd?: number;
  planId?: string;
}

interface SubscriptionViewProps {
  user: User;
  isAdmin: boolean;
  activeLicense: CabinetLicense | null;
  onNotify: (msg: string) => void;
}

function isSafeChargilyUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'pay.chargily.net' ||
        parsed.hostname.endsWith('.chargily.net') ||
        parsed.hostname.endsWith('.chargily.com'))
    );
  } catch {
    return false;
  }
}

export function SubscriptionView({
  user,
  isAdmin,
  activeLicense,
  onNotify,
}: SubscriptionViewProps) {
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('yearly');
  const [cardMethod, setCardMethod] = useState<'auto' | 'edahabia' | 'cib'>('auto');
  const [clinicName, setClinicName] = useState(activeLicense?.clinicName || '');
  const [wilaya, setWilaya] = useState(activeLicense?.wilaya || '16 - Alger');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCheckout, setActiveCheckout] = useState<ActiveCheckout | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verification, setVerification] = useState<VerificationState | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const webhookUrl = `${origin}/api/payments/chargily/webhook`;

  useEffect(() => {
    let cancelled = false;
    fetch('/api/payments/chargily/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.configured === 'boolean') {
          setGatewayStatus({
            configured: data.configured,
            mode: data.mode === 'live' ? 'live' : 'test',
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGatewayStatus({ configured: false, mode: 'test' });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedId = window.sessionStorage.getItem('clairmed_last_checkout_id');
    const params = new URLSearchParams(window.location.search);
    const paymentParam = params.get('payment');
    if (paymentParam === 'failed') {
      setError('Le paiement a été annulé ou refusé. Vous pouvez réessayer quand vous le souhaitez.');
    } else if (paymentParam === 'success' && savedId) {
      verifyCheckoutStatus(savedId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verifyCheckoutStatus = async (checkoutId: string) => {
    if (!checkoutId) return;
    setVerifying(true);
    setError(null);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch(`/api/payments/chargily/checkout/${encodeURIComponent(checkoutId)}`, {
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (!resp.ok) {
        setError('Impossible de vérifier le statut du paiement pour le moment.');
        return;
      }
      const data = (await resp.json()) as {
        paid?: boolean;
        status?: string;
        amountDzd?: number;
        planId?: string;
      };
      setVerification({
        checked: true,
        paid: Boolean(data.paid),
        status: String(data.status || 'pending'),
        amountDzd: data.amountDzd,
        planId: data.planId,
      });
      if (data.paid) {
        onNotify('Paiement confirmé par Chargily Pay ! Merci pour votre abonnement.');
      }
    } catch {
      setError('Erreur réseau lors de la vérification du paiement.');
    } finally {
      setVerifying(false);
    }
  };

  const handleStartCheckout = async () => {
    setError(null);
    setVerification(null);
    setCreating(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/payments/chargily/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          planId: selectedPlan,
          clinicName: clinicName.trim() || 'Cabinet médical ClairMedecine.Medded.dz',
          wilaya,
          ...(cardMethod !== 'auto' ? { paymentMethod: cardMethod } : {}),
          locale: 'fr',
        }),
      });

      const data = (await resp.json().catch(() => null)) as {
        checkoutId?: string;
        checkoutUrl?: string;
        planId?: PlanId;
        amountDzd?: number;
        mode?: 'test' | 'live';
        message?: string;
        error?: string;
      } | null;

      if (!resp.ok || !data?.checkoutUrl) {
        setError(
          data?.message ||
            'La passerelle Chargily Pay n’est pas encore activée. Utilisez le virement CCP / BaridiMob ou configurez la clé serveur.'
        );
        return;
      }

      if (!isSafeChargilyUrl(data.checkoutUrl)) {
        setError('URL de paiement invalide rejetée par sécurité.');
        return;
      }

      const checkout: ActiveCheckout = {
        checkoutId: data.checkoutId || '',
        checkoutUrl: data.checkoutUrl,
        planId: data.planId || selectedPlan,
        amountDzd: Number(data.amountDzd || 0),
        mode: data.mode === 'live' ? 'live' : 'test',
      };
      setActiveCheckout(checkout);
      if (checkout.checkoutId) {
        window.sessionStorage.setItem('clairmed_last_checkout_id', checkout.checkoutId);
      }
      onNotify('Session de paiement Chargily Pay créée. Ouvrez le lien sécurisé pour régler.');
    } catch {
      setError('Impossible de contacter le serveur de paiement. Réessayez.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      onNotify('URL du webhook Chargily Pay copiée.');
      window.setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      onNotify(webhookUrl);
    }
  };

  const currentPlan = PLANS.find((p) => p.id === selectedPlan) || PLANS[1];

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-gradient-to-br from-emerald-600 via-teal-600 to-blue-600 text-white rounded-2xl p-6 shadow-lg shadow-emerald-600/15 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
      >
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-100">
            <CreditCard className="w-4 h-4" />
            <span>Paiement algérien sécurisé · Chargily Pay (Edahabia & CIB)</span>
          </div>
          <h2 className="font-display text-xl font-bold">
            Abonnements mono-cabinet ClairMedecine.Medded.dz
          </h2>
          <p className="text-xs text-white/85 leading-relaxed">
            Réglez votre abonnement directement en Dinars Algériens (DA) par carte <strong>Edahabia (Algérie Poste)</strong> ou <strong>CIB</strong> via Chargily Pay, ou par virement <strong>CCP / BaridiMob</strong>. Les recettes sont ensuite versées directement sur le compte CCP de l’éditeur.
          </p>
        </div>

        <div className="bg-white/15 border border-white/25 backdrop-blur-xs rounded-xl px-4 py-3 text-xs shrink-0 space-y-1">
          <p className="text-emerald-100 font-medium">État Chargily Pay</p>
          {loadingStatus ? (
            <p className="font-semibold flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Vérification…
            </p>
          ) : gatewayStatus?.configured ? (
            <p className="font-bold flex items-center gap-1.5 text-white">
              <CheckCircle2 className="w-4 h-4 text-emerald-200" />
              Actif ({gatewayStatus.mode === 'live' ? 'Production Live' : 'Mode Test'})
            </p>
          ) : (
            <p className="font-bold flex items-center gap-1.5 text-amber-100">
              <AlertTriangle className="w-4 h-4 text-amber-200" />
              En attente de clé serveur
            </p>
          )}
        </div>
      </motion.div>

      {/* Verification banner if payment checked */}
      {verification?.checked && (
        <div
          className={`p-4 rounded-2xl border flex items-start gap-3 text-xs ${
            verification.paid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {verification.paid ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <p className="font-bold text-sm">
              {verification.paid
                ? 'Paiement vérifié et confirmé !'
                : `Paiement en attente (statut : ${verification.status})`}
            </p>
            <p>
              {verification.paid
                ? `Votre règlement de ${formatCurrency(verification.amountDzd || currentPlan.priceDzd)} a été validé par Chargily Pay. L’éditeur active ou prolonge votre licence mono-cabinet immédiatement.`
                : 'Si vous venez de finaliser le paiement sur la page Chargily Pay, patientez quelques secondes puis cliquez sur « Vérifier mon paiement ».'}
            </p>
          </div>
        </div>
      )}

      {/* Pricing Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {PLANS.map((plan) => {
          const isSelected = selectedPlan === plan.id;
          return (
            <motion.button
              key={plan.id}
              type="button"
              onClick={() => setSelectedPlan(plan.id)}
              whileHover={{ y: -2 }}
              className={`text-left rounded-2xl p-6 border transition-all flex flex-col justify-between gap-5 cursor-pointer relative ${
                plan.recommended
                  ? isSelected
                    ? 'bg-white border-2 border-emerald-600 shadow-xl shadow-emerald-600/15'
                    : 'bg-white border-2 border-emerald-200 hover:border-emerald-400 shadow-md'
                  : isSelected
                    ? 'bg-white border-2 border-blue-600 shadow-lg shadow-blue-600/10'
                    : 'bg-white border border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-900">{plan.title}</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">{plan.monthlyEquivalent}</p>
                  </div>
                  {plan.badge && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold whitespace-nowrap">
                      <Sparkles className="w-3 h-3" />
                      {plan.badge}
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-3xl font-extrabold text-slate-900">
                      {plan.priceDzd.toLocaleString('fr-DZ')} DA
                    </span>
                    <span className="text-xs font-medium text-slate-500">{plan.periodLabel}</span>
                  </div>
                  {plan.savingsLabel && (
                    <p className="text-xs font-semibold text-emerald-700 mt-1">{plan.savingsLabel}</p>
                  )}
                </div>

                <ul className="space-y-2.5 text-xs text-slate-700 border-t border-slate-100 pt-4">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div
                className={`w-full py-2.5 rounded-xl text-center text-xs font-semibold transition-colors ${
                  isSelected
                    ? plan.recommended
                      ? 'bg-emerald-600 text-white'
                      : 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {isSelected ? 'Forfait sélectionné' : 'Choisir ce forfait'}
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Checkout Form + Manual CCP / BaridiMob Alternative */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Online Payment via Chargily Pay */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Payer en ligne avec Chargily Pay
              </h3>
              <p className="text-xs text-slate-500">
                Forfait choisi : <strong className="text-slate-800">{currentPlan.title}</strong> —{' '}
                <strong className="text-emerald-700">{formatCurrency(currentPlan.priceDzd)}</strong>
              </p>
            </div>
            <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nom du cabinet médical
              </label>
              <input
                type="text"
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                placeholder="Ex. Cabinet Dr. Benali"
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Wilaya
              </label>
              <select
                value={wilaya}
                onChange={(e) => setWilaya(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-200 rounded-xl bg-white"
              >
                {ALGERIAN_WILAYAS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Carte de paiement
            </label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {[
                { id: 'auto' as const, label: 'Edahabia ou CIB' },
                { id: 'edahabia' as const, label: 'Edahabia (Poste)' },
                { id: 'cib' as const, label: 'Carte CIB' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCardMethod(opt.id)}
                  className={`py-2.5 px-2 rounded-xl border font-semibold cursor-pointer transition-colors ${
                    cardMethod === opt.id
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {activeCheckout && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
              <div className="text-xs text-emerald-900">
                <p className="font-bold">
                  Session Chargily Pay prête ({formatCurrency(activeCheckout.amountDzd)})
                </p>
                <p className="text-emerald-800 mt-0.5">
                  Référence : <span className="font-mono">{activeCheckout.checkoutId || '—'}</span>{' '}
                  · Mode : {activeCheckout.mode === 'live' ? 'Live' : 'Test (Sandbox)'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={activeCheckout.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-vivid inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white"
                >
                  <ExternalLink className="w-4 h-4" />
                  Ouvrir la page sécurisée Chargily Pay
                </a>
                {activeCheckout.checkoutId && (
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => verifyCheckoutStatus(activeCheckout.checkoutId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-100/50 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                    Vérifier mon paiement
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={creating || gatewayStatus?.configured === false}
            onClick={handleStartCheckout}
            className="btn-vivid w-full h-12 inline-flex items-center justify-center gap-2 rounded-xl text-sm font-bold text-white cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {creating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Préparation du paiement sécurisé…
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4" />
                Payer {formatCurrency(currentPlan.priceDzd)} via Chargily Pay
              </>
            )}
          </button>

          {gatewayStatus && !gatewayStatus.configured && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Le paiement en ligne Chargily Pay sera automatiquement activé dès que l’éditeur aura ajouté sa clé secrète <strong>CHARGILY_SECRET_KEY</strong> côté serveur. En attendant, le règlement par CCP / BaridiMob reste disponible.
            </p>
          )}
        </div>

        {/* Manual CCP / BaridiMob Payment Option */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Alternative : BaridiMob / Virement CCP
              </h3>
              <p className="text-xs text-slate-500">Idéal pour les praticiens sans carte activée en ligne</p>
            </div>
          </div>

          <ol className="text-xs text-slate-600 space-y-2.5 list-decimal list-inside leading-relaxed">
            <li>Choisissez votre forfait (<strong>4 500 DA/mois</strong>, <strong>12 000 DA/3 mois</strong> ou <strong>42 000 DA/an</strong>).</li>
            <li>Demandez le numéro <strong>CCP / RIP</strong> officiel directement à l’éditeur (Berbara Mahfoudh — Theniet El Had).</li>
            <li>Effectuez le virement via <strong>BaridiMob</strong> ou au bureau de poste puis envoyez le reçu.</li>
            <li>Vous recevez votre clé unique <span className="font-mono text-emerald-700">CMDZ-XXXX-XXXX-XXXX</span> activée pour votre PC.</li>
          </ol>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
            <strong className="text-slate-800">Encaissement CCP automatique avec Chargily Pay :</strong> dès qu’un médecin paie par Edahabia ou CIB, le montant s’accumule sur votre solde marchand Chargily Pay et vous pouvez le retirer directement vers votre compte <strong>CCP / RIP</strong> ou bancaire depuis votre tableau de bord Chargily.
          </div>
        </div>
      </div>

      {/* Admin-only Chargily Pay Server Configuration Guide */}
      {isAdmin && (
        <div className="bg-white border border-blue-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Settings2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Configuration Éditeur — Activer Chargily Pay (réception sur CCP)
              </h3>
              <p className="text-xs text-slate-500">
                Visible uniquement par votre compte administrateur. Aucune clé secrète n’est jamais exposée côté navigateur.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <p className="font-bold text-slate-900">1. Variables serveur à renseigner (Secrets)</p>
              <ul className="font-mono text-[11px] text-slate-700 space-y-1">
                <li>
                  <strong>CHARGILY_SECRET_KEY</strong> = sk_test_… ou sk_live_…
                </li>
                <li>
                  <strong>CHARGILY_MODE</strong> = test (sandbox) ou live (réel)
                </li>
              </ul>
              <p className="text-[11px] text-slate-500 pt-1">
                Récupérez votre clé secrète dans votre compte marchand sur <strong>pay.chargily.com</strong>.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
              <p className="font-bold text-slate-900">2. URL du Webhook (confirmation signée HMAC)</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-[11px] text-emerald-800 truncate">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedWebhook ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedWebhook ? 'Copié' : 'Copier'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Ajoutez votre compte <strong>CCP / RIP</strong> dans Chargily Pay → Payouts pour retirer vos gains.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
