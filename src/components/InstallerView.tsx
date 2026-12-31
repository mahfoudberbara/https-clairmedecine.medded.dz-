import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Download,
  KeyRound,
  ShieldCheck,
  MonitorCheck,
  Copy,
  Check,
  RefreshCw,
  Ban,
  Trash2,
  Printer,
  FileCode2,
  Info,
  Plus,
  Eye,
  ShieldAlert,
  UserCheck,
  X,
  Link2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CabinetLicense, LicenseStatus } from '../types';
import {
  ALGERIAN_WILAYAS,
  buildWindowsInstallerBat,
  buildWindowsLauncherPs1,
  generateLicenseKey,
  getDeviceSummaryLabel,
  maskHash,
} from '../lib/deviceLicense';
import { downloadTextFile, formatFullDateLabel, truncate } from '../lib/clinicUtils';
import { PWAInstallButton } from './PWAInstallButton';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { WipeDatabaseCard } from './WipeDatabaseCard';

interface InstallerViewProps {
  uid: string;
  userEmail: string;
  isAdmin: boolean;
  canPreviewPractitioner?: boolean;
  onEnterPractitionerPreview?: (
    mode: 'practitioner' | 'activation' | 'mismatch' | 'revoked',
    prefill?: { licenseKey?: string; clinicName?: string }
  ) => void;
  onLicenseCleared?: (licenseKey: string) => void;
  deviceHash: string;
  activeLicense: CabinetLicense | null;
  onNotify: (msg: string) => void;
}

const LICENSE_STATUS_LABEL: Record<LicenseStatus, string> = {
  disponible: 'Prête à installer',
  active: 'Verrouillée (1 PC)',
  revoquee: 'Révoquée',
};

const LICENSE_STATUS_CLASS: Record<LicenseStatus, string> = {
  disponible: 'bg-blue-50 text-blue-700 border-blue-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  revoquee: 'bg-rose-50 text-rose-700 border-rose-200',
};

export function InstallerView({
  uid,
  userEmail,
  isAdmin,
  canPreviewPractitioner,
  onEnterPractitionerPreview,
  onLicenseCleared,
  deviceHash,
  activeLicense,
  onNotify,
}: InstallerViewProps) {
  const { isInstalled } = usePWAInstall();
  const [licenses, setLicenses] = useState<CabinetLicense[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [newClinic, setNewClinic] = useState('');
  const [newWilaya, setNewWilaya] = useState('16 - Alger');
  const [newNotes, setNewNotes] = useState('');
  const [selectedForKit, setSelectedForKit] = useState<CabinetLicense | null>(activeLicense);
  const [kitFeedback, setKitFeedback] = useState<string | null>(null);
  const [showScriptModal, setShowScriptModal] = useState(false);

  useEffect(() => {
    const q = isAdmin
      ? query(collection(db, 'cabinetLicenses'), limit(100))
      : query(collection(db, 'cabinetLicenses'), where('boundOwnerId', '==', uid), limit(10));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CabinetLicense, 'id'>),
        }));
        list.sort((a, b) => a.clinicName.localeCompare(b.clinicName));
        setLicenses(list);
        if (!selectedForKit && list.length > 0) {
          setSelectedForKit(list[0]);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'cabinetLicenses')
    );
    return unsub;
  }, [isAdmin, uid]);

  const targetLicense = selectedForKit || activeLicense || licenses[0] || null;
  const appUrl = typeof window !== 'undefined' ? window.location.origin : 'https://clairmedecine.medded.dz';

  const handleCopy = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKey(key);
      onNotify(`Clé ${key} copiée dans le presse-papiers.`);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify(`Copiez manuellement : ${key}`);
    }
  };

  const handleMintLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setCreating(true);
    try {
      const key = generateLicenseKey();
      await setDoc(doc(collection(db, 'cabinetLicenses'), key), {
        licenseKey: key,
        ownerId: uid,
        clinicName: truncate(newClinic.trim(), 160),
        wilaya: truncate(newWilaya, 80),
        maxSeats: 1,
        status: 'disponible',
        issuedByEmail: truncate(userEmail, 180),
        ...(newNotes.trim() ? { notes: truncate(newNotes.trim(), 400) } : {}),
        activationCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewClinic('');
      setNewNotes('');
      onNotify(`Nouvelle licence mono-cabinet créée : ${key}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'cabinetLicenses');
    } finally {
      setCreating(false);
    }
  };

  const handleResetDevice = async (lic: CabinetLicense) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'cabinetLicenses', lic.licenseKey), {
        status: 'disponible',
        boundDeviceHash: '',
        boundOwnerId: '',
        boundEmail: '',
        deviceLabel: '',
        updatedAt: serverTimestamp(),
      });
      onLicenseCleared?.(lic.licenseKey);
      onNotify(`Empreinte réinitialisée : ${lic.licenseKey} peut être réinstallée sur un nouveau PC.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `cabinetLicenses/${lic.licenseKey}`);
    }
  };

  const handleToggleRevoke = async (lic: CabinetLicense) => {
    if (!isAdmin) return;
    const nextStatus: LicenseStatus = lic.status === 'revoquee' ? (lic.boundDeviceHash ? 'active' : 'disponible') : 'revoquee';
    try {
      await updateDoc(doc(db, 'cabinetLicenses', lic.licenseKey), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onNotify(
        nextStatus === 'revoquee'
          ? `Licence ${lic.licenseKey} révoquée — accès bloqué immédiatement.`
          : `Licence ${lic.licenseKey} réactivée.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `cabinetLicenses/${lic.licenseKey}`);
    }
  };

  const handleDeleteLicense = async (lic: CabinetLicense) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'cabinetLicenses', lic.licenseKey));
      if (selectedForKit?.licenseKey === lic.licenseKey) setSelectedForKit(null);
      onLicenseCleared?.(lic.licenseKey);
      onNotify(`Licence ${lic.licenseKey} supprimée.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `cabinetLicenses/${lic.licenseKey}`);
    }
  };

  const handleDownloadBat = () => {
    const msg = 'Téléchargement lancé (Installer_ClairMedecine_Medded.bat). Double-cliquez dessus sur Windows — ou utilisez « Raccourci Bureau (.url) » / « Voir / Copier le script ».';
    setKitFeedback(msg);
    onNotify(msg);
  };

  const handleDownloadUrlShortcut = () => {
    const msg = 'Téléchargement lancé (ClairMedecine.Medded.dz.url). Placez-le sur votre Bureau Windows.';
    setKitFeedback(msg);
    onNotify(msg);
  };

  const handleDownloadPs1 = () => {
    const licKey = targetLicense?.licenseKey || 'CMDZ-DEMO-2026-0001';
    const clinic = targetLicense?.clinicName || 'Cabinet ClairMedecine.Medded.dz';
    const content = buildWindowsLauncherPs1({ appUrl, licenseKey: licKey, clinicName: clinic });
    downloadTextFile('Lancer_ClairMedecine_Medded.ps1', content, 'text/plain;charset=utf-8');
    const msg = 'Lanceur protégé téléchargé (Lancer_ClairMedecine_Medded.ps1).';
    setKitFeedback(msg);
    onNotify(msg);
  };

  const currentBatScript = buildWindowsInstallerBat({
    appUrl,
    licenseKey: targetLicense?.licenseKey || 'CMDZ-DEMO-2026-0001',
    clinicName: targetLicense?.clinicName || 'Cabinet ClairMedecine.Medded.dz',
  });

  const serverBatUrl = `/api/installer/windows.bat?key=${encodeURIComponent(
    targetLicense?.licenseKey || 'CMDZ-DEMO-2026-0001'
  )}&clinic=${encodeURIComponent(targetLicense?.clinicName || 'Cabinet ClairMedecine.Medded.dz')}`;

  const handleCopyBatScript = async () => {
    try {
      await navigator.clipboard.writeText(currentBatScript);
      const msg = 'Script copié ! Ouvrez Bloc-notes → Coller → Enregistrer sous « Installer.bat » (Type : Tous les fichiers) → double-cliquez.';
      setKitFeedback(msg);
      onNotify(msg);
    } catch {
      setShowScriptModal(true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Row: Desktop Install + Device Fingerprint Lock Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="lg:col-span-7 bg-gradient-to-br from-emerald-600 via-teal-600 to-blue-600 text-white rounded-2xl p-6 shadow-lg shadow-emerald-600/15 flex flex-col justify-between gap-5"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-100">
              <Download className="w-4 h-4" />
              <span>Installation bureau native (mode application)</span>
            </div>
            <h2 className="font-display text-xl font-bold">
              Installer ClairMedecine.Medded.dz sur le PC du cabinet
            </h2>
            <p className="text-xs text-white/85 leading-relaxed max-w-xl">
              Installez ClairMedecine.Medded.dz comme une application bureau dédiée (sans barre de navigateur, icône sur le Bureau Windows et cache rapide) puis téléchargez le kit d’installation Windows verrouillé par identifiant matériel (`BIOS UUID` + `MachineGuid`).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isInstalled ? (
              <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/20 text-xs font-semibold">
                <Check className="w-4 h-4" />
                Application installée en mode Bureau
              </span>
            ) : (
              <PWAInstallButton />
            )}
            <a
              href={serverBatUrl}
              download="Installer_ClairMedecine_Medded.bat"
              onClick={handleDownloadBat}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-emerald-800 hover:bg-emerald-50 text-xs font-semibold cursor-pointer transition-colors"
            >
              <FileCode2 className="w-4 h-4" />
              Télécharger Installer.bat
            </a>
            <a
              href="/api/installer/shortcut.url"
              download="ClairMedecine.Medded.dz.url"
              onClick={handleDownloadUrlShortcut}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Link2 className="w-4 h-4" />
              Raccourci Bureau (.url)
            </a>
            <button
              type="button"
              onClick={() => setShowScriptModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              Voir / Copier le script
            </button>
          </div>
          {kitFeedback && (
            <p className="text-[11px] bg-white/15 border border-white/25 rounded-xl px-3.5 py-2 text-white font-medium">
              {kitFeedback}
            </p>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <MonitorCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Empreinte matérielle / navigateur
              </h3>
              <p className="text-xs text-slate-500">Protection anti-copie active (1 poste max)</p>
            </div>
          </div>

          <div className="space-y-2 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3.5 font-mono">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Poste détecté</span>
              <span className="text-slate-900 font-sans font-medium truncate">{getDeviceSummaryLabel()}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Empreinte SHA-256</span>
              <span className="text-emerald-700 font-semibold">{maskHash(deviceHash)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Mode licence</span>
              <span className="text-slate-900 font-sans font-semibold">
                {isAdmin ? 'Éditeur / Administrateur' : activeLicense?.licenseKey || 'Non activée'}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            {isAdmin
              ? 'Votre compte administrateur vous permet d’émettre, réinitialiser et révoquer des clés mono-cabinet sans vous bloquer lors de vos tests.'
              : 'Cette licence est liée à ce compte et à cet ordinateur. Toute copie vers un autre PC sera bloquée.'}
          </p>
        </motion.div>
      </div>

      {/* Admin Trial / Practitioner Preview Card */}
      {isAdmin && canPreviewPractitioner && onEnterPractitionerPreview && (() => {
        const availableLicense = licenses.find((l) => l.status === 'disponible') || null;
        const handleQuickActivationTrial = async () => {
          if (availableLicense) {
            onEnterPractitionerPreview('activation', {
              licenseKey: availableLicense.licenseKey,
              clinicName: availableLicense.clinicName,
            });
            return;
          }
          setCreating(true);
          try {
            const key = generateLicenseKey();
            const clinic = 'Cabinet d’essai — Theniet El Had';
            await setDoc(doc(collection(db, 'cabinetLicenses'), key), {
              licenseKey: key,
              ownerId: uid,
              clinicName: clinic,
              wilaya: '38 - Tissemsilt',
              maxSeats: 1,
              status: 'disponible',
              issuedByEmail: truncate(userEmail, 180),
              notes: 'Clé de test praticien (réinitialisable)',
              activationCount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            onNotify(`Clé d’essai générée : ${key}`);
            onEnterPractitionerPreview('activation', {
              licenseKey: key,
              clinicName: clinic,
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, 'cabinetLicenses');
          } finally {
            setCreating(false);
          }
        };

        return (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
            className="bg-gradient-to-r from-indigo-50 via-blue-50 to-emerald-50 border border-blue-200/80 rounded-2xl p-5 space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-600/20">
                  <Eye className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Essai en mode Praticien (aperçu sans risque)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
                    Testez exactement ce que voit un médecin client — activation par clé, interface praticien sans console éditeur, blocage anti-copie et révocation. Revenez en mode Admin en un clic.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={creating}
                  onClick={handleQuickActivationTrial}
                  className="btn-cobalt inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {availableLicense ? 'Tester l’activation' : 'Créer clé d’essai & tester'}
                </button>
                <button
                  type="button"
                  onClick={() => onEnterPractitionerPreview('practitioner')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Interface Praticien
                </button>
                <button
                  type="button"
                  onClick={() => onEnterPractitionerPreview('mismatch')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Simuler PC refusé
                </button>
                <button
                  type="button"
                  onClick={() => onEnterPractitionerPreview('revoked')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Simuler révoquée
                </button>
              </div>
            </div>

            {availableLicense && (
              <div className="pt-3 border-t border-blue-200/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Clé prête à tester :{' '}
                  <strong className="font-mono text-emerald-800">{availableLicense.licenseKey}</strong>{' '}
                  <span className="text-slate-500">({availableLicense.clinicName})</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(availableLicense.licenseKey)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                >
                  {copiedKey === availableLicense.licenseKey ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Copiée
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copier la clé
                    </>
                  )}
                </button>
              </div>
            )}
          </motion.div>
        );
      })()}

      {/* Windows Kit Instructions + Printable Certificate */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-bold text-slate-900">
            Procédure d’installation chez le cabinet
          </h3>
          <ol className="text-xs text-slate-600 space-y-3 list-decimal list-inside leading-relaxed">
            <li>
              <strong className="text-slate-900">Émettre la clé unique</strong> : générez une licence <span className="font-mono text-emerald-700">CMDZ-XXXX-XXXX-XXXX</span> réservée au cabinet (1 poste max).
            </li>
            <li>
              <strong className="text-slate-900">Télécharger l’installateur tout-en-un</strong> : cliquez sur <em>Télécharger Installer.bat</em> (il contient déjà le lanceur protégé intégré — un seul fichier suffit).
            </li>
            <li>
              <strong className="text-slate-900">Exécuter sur le PC du cabinet</strong> : double-cliquez sur <span className="font-mono">Installer_ClairMedecine_Medded.bat</span>. Il verrouille l’empreinte matérielle unique du PC, crée l’icône Bureau et lance l’application automatiquement.
            </li>
            <li>
              <strong className="text-slate-900">Activer la clé en ligne</strong> : connectez le médecin avec son compte Google, saisissez la clé — elle devient définitivement liée à ce cabinet et à ce PC.
            </li>
          </ol>

          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-[11px] text-amber-900">
            <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Transparence technique :</strong> le script Windows et le verrou Firestore empêchent efficacement la copie courante entre PC/cabinets. Pour une protection matérielle inviolable hors ligne (sans navigateur), un empaquetage natif (Electron / Tauri signé ou clé USB HASP) est recommandé.
            </span>
          </div>
        </div>

        {/* Printable License Certificate */}
        <div className="lg:col-span-7 print-area bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="font-display text-lg font-bold text-emerald-700">ClairMedecine.Medded.dz</p>
              <p className="text-xs text-slate-500">Certificat d’installation & Licence mono-cabinet</p>
            </div>
            <div className="text-right text-xs">
              <p className="font-mono font-bold text-slate-900">
                {targetLicense?.licenseKey || 'En attente de sélection'}
              </p>
              <p className="text-[11px] text-slate-500">Émis le {formatFullDateLabel()}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-slate-500">Cabinet titulaire</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {targetLicense?.clinicName || 'Cabinet médical à attribuer'}
              </p>
              <p className="text-slate-500 mt-0.5">{targetLicense?.wilaya || 'Algérie'}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
              <p className="text-slate-500">Restriction d’usage</p>
              <p className="font-semibold text-emerald-700 mt-0.5">1 seul cabinet · 1 seul ordinateur</p>
              <p className="text-slate-500 mt-0.5">Copie et transfert interdits</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <span className="font-mono">
                Empreinte PC liée : {maskHash(targetLicense?.boundDeviceHash)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer le certificat
            </button>
          </div>

          <p className="pt-3 border-t border-slate-100 text-[10px] text-slate-400 text-center">
            © {new Date().getFullYear()} <strong className="font-semibold text-slate-600">Berbara Mahfoudh</strong> — Software Engineer · Theniet El Had · Copyright Reserved
          </p>
        </div>
      </div>

      {/* Admin License Issuance & Remote Control Console */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Console Éditeur — Gestion des licences mono-cabinet ({licenses.length})
              </h3>
              <p className="text-xs text-slate-500">
                Générez des clés uniques, téléchargez le kit Windows par cabinet, réinitialisez un poste remplacé ou révoquez une copie.
              </p>
            </div>
          </div>

          <form onSubmit={handleMintLicense} className="p-6 border-b border-slate-100 bg-slate-50/70 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nom du cabinet client</label>
              <input
                required
                placeholder="Ex. Cabinet Dr. Khelifi — Hydra"
                value={newClinic}
                onChange={(e) => setNewClinic(e.target.value)}
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Wilaya</label>
              <select
                value={newWilaya}
                onChange={(e) => setNewWilaya(e.target.value)}
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {ALGERIAN_WILAYAS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Note interne (optionnel)</label>
              <input
                placeholder="Ex. Contrat annuel 2026"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={creating}
                className="btn-vivid w-full h-10 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                {creating ? 'Création...' : 'Créer clé'}
              </button>
            </div>
          </form>

          {licenses.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Aucune licence émise pour le moment. Créez votre première clé mono-cabinet ci-dessus pour générer un kit d’installation dédié.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-6">Clé de licence</th>
                    <th className="py-3 px-4">Cabinet / Wilaya</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4">Poste lié</th>
                    <th className="py-3 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {licenses.map((lic) => {
                    const selected = targetLicense?.licenseKey === lic.licenseKey;
                    return (
                      <tr
                        key={lic.licenseKey}
                        className={selected ? 'bg-emerald-50/40' : 'hover:bg-slate-50/60'}
                      >
                        <td className="py-3.5 px-6 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <KeyRound className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span className="font-mono font-bold text-slate-900">{lic.licenseKey}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(lic.licenseKey)}
                              title="Copier la clé"
                              className="p-1 text-slate-400 hover:text-emerald-700 cursor-pointer"
                            >
                              {copiedKey === lic.licenseKey ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900">{lic.clinicName}</p>
                          <p className="text-[11px] text-slate-500">
                            {lic.wilaya}
                            {lic.boundEmail ? ` · ${lic.boundEmail}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${LICENSE_STATUS_CLASS[lic.status]}`}>
                            {LICENSE_STATUS_LABEL[lic.status]}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {lic.boundDeviceHash ? (
                            <div>
                              <p>{maskHash(lic.boundDeviceHash)}</p>
                              <p className="font-sans text-slate-400">{lic.deviceLabel}</p>
                            </div>
                          ) : (
                            <span className="font-sans text-slate-400">Aucun poste</span>
                          )}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedForKit(lic)}
                              className="px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                            >
                              Kit PC
                            </button>
                            {lic.boundDeviceHash && (
                              <button
                                type="button"
                                onClick={() => handleResetDevice(lic)}
                                title="Réinitialiser pour changement de PC"
                                className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-md cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleRevoke(lic)}
                              title={lic.status === 'revoquee' ? 'Réactiver la licence' : 'Révoquer cette licence'}
                              className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteLicense(lic)}
                              title="Supprimer la clé"
                              className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <WipeDatabaseCard ownerId={uid} isAdmin={isAdmin} onNotify={onNotify} />

      {showScriptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Script Windows (Installer_ClairMedecine_Medded.bat)
                </h3>
                <p className="text-xs text-slate-500">
                  Collez ce contenu dans Bloc-notes et enregistrez-le sous <strong>Installer.bat</strong> (Type : Tous les fichiers).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScriptModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 bg-slate-950">
              <pre className="text-[11px] font-mono text-emerald-300 whitespace-pre leading-relaxed">
                {currentBatScript}
              </pre>
            </div>
            <div className="px-6 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleDownloadPs1}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Télécharger aussi Lanceur.ps1
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyBatScript}
                  className="btn-cobalt inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copier tout le script
                </button>
                <button
                  type="button"
                  onClick={() => setShowScriptModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
