import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ShieldAlert,
  KeyRound,
  Lock,
  MonitorCheck,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  Ban,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CabinetLicense } from '../types';
import {
  ALGERIAN_WILAYAS,
  getDeviceSummaryLabel,
  isValidLicenseFormat,
  maskHash,
} from '../lib/deviceLicense';
import { formatNowTimestampLabel, logAuditEvent, truncate } from '../lib/clinicUtils';

interface LicenseGateProps {
  mode: 'activation' | 'mismatch' | 'revoked';
  uid: string;
  userEmail: string;
  actorName: string;
  deviceHash: string;
  license?: CabinetLicense | null;
  initialLicenseKey?: string;
  initialClinicName?: string;
  onActivated: (license: CabinetLicense) => void;
  onSignOut: () => void;
}

export function LicenseGate({
  mode,
  uid,
  userEmail,
  actorName,
  deviceHash,
  license,
  initialLicenseKey = '',
  initialClinicName = '',
  onActivated,
  onSignOut,
}: LicenseGateProps) {
  const [licenseKey, setLicenseKey] = useState(initialLicenseKey);
  const [clinicName, setClinicName] = useState(initialClinicName);
  const [wilaya, setWilaya] = useState('16 - Alger');
  const [cnomNumber, setCnomNumber] = useState('');
  const [deviceLabel, setDeviceLabel] = useState(getDeviceSummaryLabel());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanedKey = licenseKey.trim().toUpperCase();
    if (!isValidLicenseFormat(cleanedKey)) {
      setError('Format invalide. Attendu : CMDZ-XXXX-XXXX-XXXX.');
      return;
    }
    if (clinicName.trim().length < 2) {
      setError('Indiquez le nom exact du cabinet médical.');
      return;
    }

    setSubmitting(true);
    try {
      const ref = doc(db, 'cabinetLicenses', cleanedKey);
      let snap;
      try {
        snap = await getDoc(ref);
      } catch {
        setError('Clé introuvable ou déjà verrouillée sur un autre cabinet. Contactez l’éditeur.');
        return;
      }

      if (!snap.exists()) {
        setError('Cette clé de licence n’existe pas dans le registre officiel ClairMedecine.Medded.dz.');
        return;
      }

      const data = snap.data() as Omit<CabinetLicense, 'id'>;
      if (data.status === 'revoquee') {
        setError('Cette licence a été révoquée par l’éditeur.');
        return;
      }
      if (data.status === 'active' && data.boundOwnerId !== uid) {
        setError('Copie refusée : cette licence est déjà utilisée par un autre cabinet.');
        return;
      }
      if (data.status === 'active' && data.boundDeviceHash && data.boundDeviceHash !== deviceHash) {
        setError('Copie refusée : cette licence est verrouillée sur un autre ordinateur du cabinet.');
        return;
      }

      if (data.status === 'disponible') {
        const activatedAtLabel = formatNowTimestampLabel();
        await updateDoc(ref, {
          status: 'active',
          boundOwnerId: uid,
          boundEmail: truncate(userEmail, 180),
          boundDeviceHash: deviceHash,
          deviceLabel: truncate(deviceLabel.trim() || getDeviceSummaryLabel(), 120),
          clinicName: truncate(clinicName.trim(), 160),
          wilaya: truncate(wilaya, 80),
          ...(cnomNumber.trim() ? { cnomNumber: truncate(cnomNumber.trim(), 32) } : {}),
          activatedAtLabel,
          activationCount: (data.activationCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });

        await logAuditEvent({
          ownerId: uid,
          actorName,
          action: 'activation_licence',
          resourceType: 'Licence Mono-Cabinet',
          resourceId: cleanedKey,
          resourceLabel: `${clinicName.trim()} (${wilaya})`,
          details: `Poste verrouillé (${maskHash(deviceHash)}) — 1 poste maximum autorisé.`,
        });

        onActivated({
          ...data,
          id: cleanedKey,
          status: 'active',
          boundOwnerId: uid,
          boundEmail: userEmail,
          boundDeviceHash: deviceHash,
          deviceLabel: deviceLabel.trim() || getDeviceSummaryLabel(),
          clinicName: clinicName.trim(),
          wilaya,
          cnomNumber: cnomNumber.trim() || undefined,
          activatedAtLabel,
          activationCount: (data.activationCount || 0) + 1,
        });
      } else {
        onActivated({ ...data, id: cleanedKey });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `cabinetLicenses/${cleanedKey}`);
      setError('Impossible d’activer cette licence. Vérifiez la clé et réessayez.');
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'mismatch') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-lg bg-white border-2 border-rose-200 rounded-2xl p-8 shadow-xl shadow-rose-900/10 space-y-5"
        >
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-600 to-orange-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/25">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Copie ou poste non autorisé détecté
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Cette licence <strong>ClairMedecine.Medded.dz</strong> est strictement verrouillée sur un seul cabinet et un seul ordinateur d’origine. L’exécution sur un autre PC ou une copie du logiciel n’est pas autorisée.
            </p>
          </div>
          <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-4 text-xs space-y-1.5 font-mono">
            <div className="flex justify-between gap-2">
              <span className="text-rose-700">Licence</span>
              <span className="font-semibold text-slate-900">{license?.licenseKey}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-rose-700">Cabinet autorisé</span>
              <span className="font-sans font-semibold text-slate-900">{license?.clinicName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-rose-700">Empreinte autorisée</span>
              <span className="text-slate-900">{maskHash(license?.boundDeviceHash)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-rose-700">Ce poste</span>
              <span className="text-rose-800 font-semibold">{maskHash(deviceHash)}</span>
            </div>
          </div>
          <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              En cas de changement légitime d’ordinateur au sein du même cabinet, contactez l’éditeur pour réinitialiser l’empreinte matérielle de votre clé.
            </span>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Se déconnecter
          </button>
          <p className="pt-2 border-t border-slate-100 text-[10px] text-slate-400 text-center">
            © {new Date().getFullYear()} <strong className="font-semibold text-slate-600">Berbara Mahfoudh</strong> — Software Engineer · Theniet El Had · Copyright Reserved
          </p>
        </motion.div>
      </div>
    );
  }

  if (mode === 'revoked') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md bg-white border-2 border-amber-200 rounded-2xl p-8 shadow-xl space-y-5 text-center"
        >
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Ban className="w-7 h-7" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Licence suspendue ou révoquée
            </h1>
            <p className="text-sm text-slate-600 mt-1.5">
              La clé <span className="font-mono font-semibold">{license?.licenseKey}</span> a été désactivée par l’administrateur ClairMedecine.Medded.dz.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Se déconnecter
          </button>
          <p className="pt-2 border-t border-slate-100 text-[10px] text-slate-400 text-center">
            © {new Date().getFullYear()} <strong className="font-semibold text-slate-600">Berbara Mahfoudh</strong> — Software Engineer · Theniet El Had · Copyright Reserved
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/10 overflow-hidden"
      >
        <div className="px-6 sm:px-8 py-6 bg-gradient-to-r from-emerald-600 via-teal-600 to-blue-600 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold">
                Assistant d’installation — ClairMedecine.Medded.dzecine.Medded.dz
              </h1>
              <p className="text-xs text-white/85">
                Activation obligatoire mono-cabinet et verrouillage anti-copie sur ce poste
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleActivate} className="p-6 sm:p-8 space-y-5">
          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-900">
            <MonitorCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">Empreinte de cet ordinateur détectée</p>
              <p className="font-mono text-[11px] text-emerald-800">
                {maskHash(deviceHash)} · {deviceLabel}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Clé de licence officielle (1 seul cabinet / 1 seul PC)
            </label>
            <input
              type="text"
              required
              placeholder="CMDZ-XXXX-XXXX-XXXX"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
              className="w-full h-11 px-3.5 font-mono text-sm tracking-wider border border-slate-300 rounded-xl uppercase focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nom du cabinet médical
              </label>
              <input
                type="text"
                required
                placeholder="Ex. Cabinet Dr. Benali"
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                N° CNOM (optionnel)
              </label>
              <input
                type="text"
                placeholder="Ex. DZ-16-48210"
                value={cnomNumber}
                onChange={(e) => setCnomNumber(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono border border-slate-200 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Désignation de ce poste
              </label>
              <input
                type="text"
                required
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-xl"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] text-slate-500">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span>
              Une fois validée, cette clé sera définitivement liée à votre compte (<strong className="text-slate-700">{userEmail}</strong>) et à l’empreinte de cet ordinateur. Toute copie vers un autre PC sera automatiquement bloquée.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onSignOut}
              className="px-4 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-xl cursor-pointer"
            >
              Changer de compte
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-vivid inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white rounded-xl cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Vérification...' : 'Installer et verrouiller sur ce PC'}
            </button>
          </div>
          <p className="pt-3 border-t border-slate-100 text-[10px] text-slate-400 text-center">
            © {new Date().getFullYear()} <strong className="font-semibold text-slate-600">Berbara Mahfoudh</strong> — Software Engineer · Theniet El Had · Copyright Reserved
          </p>
        </form>
      </motion.div>
    </div>
  );
}
