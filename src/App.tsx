import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  LayoutDashboard,
  Calendar,
  Users,
  Smartphone,
  Video,
  FileText,
  Receipt,
  ShieldCheck,
  HardDriveDownload,
  LogOut,
  Menu,
  X,
  Eye,
  ArrowLeft,
  CreditCard,
} from 'lucide-react';
import { Analytics } from '@vercel/analytics/react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { AgendaView } from './components/AgendaView';
import { PatientsView } from './components/PatientsView';
import { MobileRemindersView } from './components/MobileRemindersView';
import { TeleconsultView } from './components/TeleconsultView';
import { PrescriptionsView } from './components/PrescriptionsView';
import { BillingView } from './components/BillingView';
import { RgpdView } from './components/RgpdView';
import { InstallerView } from './components/InstallerView';
import { SubscriptionView } from './components/SubscriptionView';
import { LicenseGate } from './components/LicenseGate';
import { PWAInstallButton } from './components/PWAInstallButton';
import { seedClinicDemoData } from './lib/seedData';
import { ADMIN_EMAIL, computeDeviceFingerprintHash, maskHash } from './lib/deviceLicense';
import { logAuditEvent } from './lib/clinicUtils';
import type {
  Appointment,
  AppSection,
  AuditLog,
  CabinetLicense,
  Invoice,
  Patient,
  Practitioner,
  Prescription,
  Reminder,
} from './types';

const NAV_ITEMS: { id: AppSection; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard },
  { id: 'agenda', label: 'Agenda partagé', shortLabel: 'Agenda', icon: Calendar },
  { id: 'patients', label: 'Patients & DMP', shortLabel: 'DMP', icon: Users },
  { id: 'mobile', label: 'Mobile & Rappels', shortLabel: 'Mobile', icon: Smartphone },
  { id: 'teleconsult', label: 'Téléconsultation', shortLabel: 'Vidéo', icon: Video },
  { id: 'prescriptions', label: 'Ordonnances', shortLabel: 'Ordonn.', icon: FileText },
  { id: 'billing', label: 'Facturation (DA)', shortLabel: 'Factures', icon: Receipt },
  { id: 'rgpd', label: 'Loi 18-07 & RGPD', shortLabel: 'Sécurité', icon: ShieldCheck },
  { id: 'installer', label: 'Installateur & Licence', shortLabel: 'Install.', icon: HardDriveDownload },
  { id: 'subscription', label: 'Abonnement & CCP', shortLabel: 'Tarifs', icon: CreditCard },
];

const SECTION_TITLES: Record<AppSection, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Tableau de bord analytique',
    subtitle: 'Suivi d’activité du cabinet en Algérie, rendez-vous et recettes en Dinars Algériens (DA).',
  },
  agenda: {
    title: 'Agenda partagé',
    subtitle: 'Planning multi-praticiens synchronisé en temps réel avec l’espace mobile patient.',
  },
  patients: {
    title: 'Dossiers patients & DMP',
    subtitle: 'Dossier Médical Partagé, affiliation CNAS / CASNOS, Carte Chifa et consentements.',
  },
  mobile: {
    title: 'Application mobile & rappels',
    subtitle: 'Compagnon patient interactif et rappels automatisés SMS (+213) / Push.',
  },
  teleconsult: {
    title: 'Téléconsultations intégrées',
    subtitle: 'Salle vidéo sécurisée, messagerie instantanée et synthèse DMP latérale.',
  },
  prescriptions: {
    title: 'Prescriptions électroniques',
    subtitle: 'Ordonnances CNOM avec contrôle allergique, signature et empreinte SHA-256.',
  },
  billing: {
    title: 'Facturation sécurisée (DZD)',
    subtitle: 'Actes algériens en DA, répartition CNAS/CASNOS (80 %), Edahabia/CIB et signature.',
  },
  rgpd: {
    title: 'Conformité Loi 18-07 & RGPD',
    subtitle: 'Protection des données personnelles (ANPDP), journal d’audit immuable et portabilité.',
  },
  installer: {
    title: 'Installateur & Licence mono-cabinet',
    subtitle: 'Installation bureau (PWA), kit Windows anti-copie matériel et gestion des clés officielles.',
  },
  subscription: {
    title: 'Abonnement & Paiement (Chargily Pay)',
    subtitle: 'Forfaits mensuels, trimestriels ou annuels en DA — règlement Edahabia / CIB ou virement CCP / BaridiMob.',
  },
};

function ClinicApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [section, setSection] = useState<AppSection>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('payment')) {
      return 'subscription';
    }
    return 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [practitioners, setPractitioners] = useState<Practitioner[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [selectedTeleconsultId, setSelectedTeleconsultId] = useState<string | null>(null);
  const [rxPatientId, setRxPatientId] = useState<string | null>(null);
  const [billingAppt, setBillingAppt] = useState<Appointment | null>(null);

  const [deviceHash, setDeviceHash] = useState<string>('');
  const [activeLicense, setActiveLicense] = useState<CabinetLicense | null>(null);
  const [licenseReady, setLicenseReady] = useState(false);
  const [mismatchLogged, setMismatchLogged] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [practitionerPreview, setPractitionerPreview] = useState<
    'off' | 'practitioner' | 'activation' | 'mismatch' | 'revoked'
  >('off');
  const [previewPrefill, setPreviewPrefill] = useState<{ licenseKey?: string; clinicName?: string }>({});

  const desktopNavRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const mobileNavRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const bottomNavRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectSection = (id: AppSection, closeMobile = false) => {
    setSection(id);
    if (id !== 'billing') setBillingAppt(null);
    if (closeMobile) setMobileMenuOpen(false);
  };

  const handleNavKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
    refs: React.MutableRefObject<(HTMLButtonElement | null)[]>,
    itemsCount: number,
    options: { activateOnMove: boolean; closeOnEscape?: boolean }
  ) => {
    if (e.key === 'Escape' && options.closeOnEscape) {
      e.preventDefault();
      setMobileMenuOpen(false);
      return;
    }

    let nextIndex = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      nextIndex = (index + 1) % itemsCount;
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + itemsCount) % itemsCount;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = itemsCount - 1;
    }

    if (nextIndex === -1) return;
    e.preventDefault();

    const targetBtn = refs.current[nextIndex];
    if (targetBtn) {
      targetBtn.focus();
      targetBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (options.activateOnMove && NAV_ITEMS[nextIndex]) {
      selectSection(NAV_ITEMS[nextIndex].id);
    }
  };

  useEffect(() => {
    const activeIndex = NAV_ITEMS.findIndex((item) => item.id === section);
    if (activeIndex >= 0) {
      desktopNavRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [section]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const activeIndex = Math.max(0, NAV_ITEMS.findIndex((item) => item.id === section));
    const timer = window.setTimeout(() => {
      const btn = mobileNavRefs.current[activeIndex];
      btn?.focus();
      btn?.scrollIntoView({ block: 'nearest' });
    }, 20);
    return () => window.clearTimeout(timer);
  }, [mobileMenuOpen, section]);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      e.preventDefault();
      const currentIdx = NAV_ITEMS.findIndex((item) => item.id === section);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = (currentIdx + delta + NAV_ITEMS.length) % NAV_ITEMS.length;
      const nextItem = NAV_ITEMS[nextIdx];
      selectSection(nextItem.id);
      const btn = desktopNavRefs.current[nextIdx];
      if (btn) {
        btn.focus();
        btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [section]);

  useEffect(() => {
    computeDeviceFingerprintHash().then(setDeviceHash);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3600);
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        setPractitionerPreview('off');
        setPreviewPrefill({});
      }
      if (u && u.emailVerified) {
        try {
          const ref = doc(db, 'users', u.uid);
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            const isBootAdmin = u.email === 'mahfoudhberbara@gmail.com';
            await setDoc(ref, {
              ownerId: u.uid,
              displayName: (u.displayName || u.email || 'Praticien').slice(0, 120),
              ...(u.email ? { email: u.email.slice(0, 180) } : {}),
              clinicName: 'Cabinet médical ClairMedecine.Medded.dz',
              role: isBootAdmin ? 'admin' : 'practitioner',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          console.error('Profil utilisateur:', err);
        }
      }
    });
    return unsub;
  }, []);

  const uid = user?.uid;
  const isAdmin = user?.email === ADMIN_EMAIL;
  const effectiveIsAdmin = isAdmin && practitionerPreview === 'off';

  useEffect(() => {
    if (!authReady || !uid) {
      setActiveLicense(null);
      setLicenseReady(false);
      setMismatchLogged(false);
      return;
    }
    if (isAdmin) {
      setLicenseReady(true);
      return;
    }
    const qLic = query(collection(db, 'cabinetLicenses'), where('boundOwnerId', '==', uid), limit(1));
    const unsub = onSnapshot(
      qLic,
      (snap) => {
        if (snap.empty) {
          setActiveLicense(null);
        } else {
          const d = snap.docs[0];
          setActiveLicense({ id: d.id, ...(d.data() as Omit<CabinetLicense, 'id'>) });
        }
        setLicenseReady(true);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'cabinetLicenses');
        setLicenseReady(true);
      }
    );
    return unsub;
  }, [authReady, uid, isAdmin]);

  useEffect(() => {
    if (
      !isAdmin &&
      uid &&
      activeLicense &&
      activeLicense.status === 'active' &&
      deviceHash &&
      activeLicense.boundDeviceHash &&
      activeLicense.boundDeviceHash !== deviceHash &&
      !mismatchLogged
    ) {
      setMismatchLogged(true);
      logAuditEvent({
        ownerId: uid,
        actorName: user?.displayName || user?.email || 'Poste inconnu',
        action: 'tentative_copie_bloquee',
        resourceType: 'Licence Mono-Cabinet',
        resourceId: activeLicense.licenseKey,
        resourceLabel: `${activeLicense.clinicName} — Accès refusé`,
        details: `Empreinte non autorisée : ${maskHash(deviceHash)} (attendue : ${maskHash(activeLicense.boundDeviceHash)}).`,
      }).catch(() => undefined);
    }
  }, [isAdmin, uid, activeLicense, deviceHash, mismatchLogged, user?.displayName, user?.email]);

  useEffect(() => {
    if (!authReady || !uid) {
      setPractitioners([]);
      setPatients([]);
      setAppointments([]);
      setPrescriptions([]);
      setInvoices([]);
      setReminders([]);
      setAuditLogs([]);
      return;
    }
    if (!isAdmin && (!licenseReady || !activeLicense || activeLicense.status !== 'active' || (deviceHash && activeLicense.boundDeviceHash !== deviceHash))) {
      return;
    }

    const qPract = query(collection(db, 'practitioners'), where('ownerId', '==', uid), limit(30));
    const qPat = query(collection(db, 'patients'), where('ownerId', '==', uid), limit(100));
    const qAppt = query(collection(db, 'appointments'), where('ownerId', '==', uid), limit(150));
    const qRx = query(collection(db, 'prescriptions'), where('ownerId', '==', uid), limit(100));
    const qInv = query(collection(db, 'invoices'), where('ownerId', '==', uid), limit(100));
    const qRem = query(collection(db, 'reminders'), where('ownerId', '==', uid), limit(100));
    const qLogs = query(collection(db, 'auditLogs'), where('ownerId', '==', uid), limit(100));

    const u1 = onSnapshot(
      qPract,
      (s) => setPractitioners(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Practitioner, 'id'>) }))),
      (e) => handleFirestoreError(e, OperationType.LIST, 'practitioners')
    );
    const u2 = onSnapshot(
      qPat,
      (s) => setPatients(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Patient, 'id'>) }))),
      (e) => handleFirestoreError(e, OperationType.LIST, 'patients')
    );
    const u3 = onSnapshot(
      qAppt,
      (s) => setAppointments(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))),
      (e) => handleFirestoreError(e, OperationType.LIST, 'appointments')
    );
    const u4 = onSnapshot(
      qRx,
      (s) => setPrescriptions(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Prescription, 'id'>) }))),
      (e) => handleFirestoreError(e, OperationType.LIST, 'prescriptions')
    );
    const u5 = onSnapshot(
      qInv,
      (s) => setInvoices(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Invoice, 'id'>) }))),
      (e) => handleFirestoreError(e, OperationType.LIST, 'invoices')
    );
    const u6 = onSnapshot(
      qRem,
      (s) => setReminders(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reminder, 'id'>) }))),
      (e) => handleFirestoreError(e, OperationType.LIST, 'reminders')
    );
    const u7 = onSnapshot(
      qLogs,
      (s) => {
        const list = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
        list.sort((a, b) => b.timestampLabel.localeCompare(a.timestampLabel));
        setAuditLogs(list);
      },
      (e) => handleFirestoreError(e, OperationType.LIST, 'auditLogs')
    );

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
    };
  }, [authReady, uid, isAdmin, licenseReady, activeLicense?.status, activeLicense?.boundDeviceHash, deviceHash]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Impossible de finaliser la connexion Google. Réessayez.'
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      await seedClinicDemoData(user.uid, user.displayName || user.email || 'Praticien');
      notify('Données de démonstration chargées avec succès.');
    } catch (err) {
      notify('Erreur lors du chargement des données de démonstration.');
      console.error(err);
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F7F8] flex items-center justify-center">
        <p className="text-sm text-slate-500">Chargement de ClairMedecine.Medded.dz…</p>
      </div>
    );
  }

  if (!user) {
    return <AuthGate onSignIn={handleSignIn} loading={authLoading} error={authError} />;
  }

  const actorName = user.displayName || user.email || 'Praticien';
  const currentMeta = SECTION_TITLES[section];

  if (!isAdmin && (!licenseReady || !deviceHash)) {
    return (
      <div className="min-h-screen bg-[#F5F7F8] flex items-center justify-center">
        <p className="text-sm text-slate-500">Vérification de la licence mono-cabinet…</p>
      </div>
    );
  }

  if (!isAdmin && !activeLicense) {
    return (
      <LicenseGate
        mode="activation"
        uid={user.uid}
        userEmail={user.email || ''}
        actorName={actorName}
        deviceHash={deviceHash}
        onActivated={(lic) => {
          setActiveLicense(lic);
          notify(`Licence ${lic.licenseKey} activée et verrouillée sur ce PC.`);
        }}
        onSignOut={() => signOut(auth)}
      />
    );
  }

  if (!isAdmin && activeLicense?.status === 'revoquee') {
    return (
      <LicenseGate
        mode="revoked"
        uid={user.uid}
        userEmail={user.email || ''}
        actorName={actorName}
        deviceHash={deviceHash}
        license={activeLicense}
        onActivated={setActiveLicense}
        onSignOut={() => signOut(auth)}
      />
    );
  }

  if (!isAdmin && activeLicense?.boundDeviceHash && activeLicense.boundDeviceHash !== deviceHash) {
    return (
      <LicenseGate
        mode="mismatch"
        uid={user.uid}
        userEmail={user.email || ''}
        actorName={actorName}
        deviceHash={deviceHash}
        license={activeLicense}
        onActivated={setActiveLicense}
        onSignOut={() => signOut(auth)}
      />
    );
  }

  if (isAdmin && practitionerPreview === 'activation') {
    return (
      <div className="relative min-h-screen bg-[#F5F7F8]">
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2 rounded-full bg-slate-900/95 text-white text-xs shadow-xl backdrop-blur-sm max-w-[94vw]">
          <span className="inline-flex items-center gap-1.5 font-medium truncate">
            <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate">Aperçu Praticien — Activation de licence</span>
          </span>
          <button
            type="button"
            onClick={() => setPractitionerPreview('off')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-slate-900 font-semibold hover:bg-emerald-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
            Mode Admin
          </button>
        </div>
        <div className="pt-12">
          <LicenseGate
            mode="activation"
            uid={user.uid}
            userEmail={user.email || ''}
            actorName={actorName}
            deviceHash={deviceHash || '00000000000000000000000000000000'}
            initialLicenseKey={previewPrefill.licenseKey}
            initialClinicName={previewPrefill.clinicName}
            onActivated={(lic) => {
              setActiveLicense(lic);
              setPreviewPrefill({});
              setPractitionerPreview('practitioner');
              notify(`Test réussi : licence ${lic.licenseKey} activée. Vous voyez l’interface Praticien.`);
            }}
            onSignOut={() => setPractitionerPreview('off')}
          />
        </div>
      </div>
    );
  }

  if (isAdmin && practitionerPreview === 'mismatch') {
    const simulatedMismatchLicense: CabinetLicense =
      activeLicense && activeLicense.boundDeviceHash && activeLicense.boundDeviceHash !== deviceHash
        ? activeLicense
        : {
            id: activeLicense?.id || 'CMDZ-DEMO-2026-0001',
            licenseKey: activeLicense?.licenseKey || 'CMDZ-DEMO-2026-0001',
            ownerId: user.uid,
            clinicName: activeLicense?.clinicName || 'Cabinet Médical Aperçu — Alger',
            wilaya: activeLicense?.wilaya || '16 - Alger',
            maxSeats: 1,
            status: 'active',
            boundDeviceHash: 'A1B2C3D4E5F60718293A4B5C6D7E8F90',
          };

    return (
      <div className="relative min-h-screen bg-[#F5F7F8]">
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2 rounded-full bg-slate-900/95 text-white text-xs shadow-xl backdrop-blur-sm max-w-[94vw]">
          <span className="inline-flex items-center gap-1.5 font-medium truncate">
            <Eye className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span className="truncate">Aperçu Praticien — Blocage PC non autorisé (simulation)</span>
          </span>
          <button
            type="button"
            onClick={() => setPractitionerPreview('off')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-slate-900 font-semibold hover:bg-emerald-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
            Mode Admin
          </button>
        </div>
        <div className="pt-12">
          <LicenseGate
            mode="mismatch"
            uid={user.uid}
            userEmail={user.email || ''}
            actorName={actorName}
            deviceHash={deviceHash || '00000000000000000000000000000000'}
            license={simulatedMismatchLicense}
            onActivated={() => setPractitionerPreview('practitioner')}
            onSignOut={() => setPractitionerPreview('off')}
          />
        </div>
      </div>
    );
  }

  if (isAdmin && practitionerPreview === 'revoked') {
    const simulatedRevokedLicense: CabinetLicense = activeLicense || {
      id: 'CMDZ-DEMO-2026-0001',
      licenseKey: 'CMDZ-DEMO-2026-0001',
      ownerId: user.uid,
      clinicName: 'Cabinet Médical Aperçu — Alger',
      wilaya: '16 - Alger',
      maxSeats: 1,
      status: 'revoquee',
    };

    return (
      <div className="relative min-h-screen bg-[#F5F7F8]">
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2 rounded-full bg-slate-900/95 text-white text-xs shadow-xl backdrop-blur-sm max-w-[94vw]">
          <span className="inline-flex items-center gap-1.5 font-medium truncate">
            <Eye className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Aperçu Praticien — Licence révoquée (simulation)</span>
          </span>
          <button
            type="button"
            onClick={() => setPractitionerPreview('off')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-slate-900 font-semibold hover:bg-emerald-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
            Mode Admin
          </button>
        </div>
        <div className="pt-12">
          <LicenseGate
            mode="revoked"
            uid={user.uid}
            userEmail={user.email || ''}
            actorName={actorName}
            deviceHash={deviceHash || '00000000000000000000000000000000'}
            license={simulatedRevokedLicense}
            onActivated={() => setPractitionerPreview('practitioner')}
            onSignOut={() => setPractitionerPreview('off')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7F8] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[268px] shrink-0 bg-white/95 backdrop-blur-md border-r border-slate-200/80 flex-col sticky top-0 h-screen">
        <div className="h-16 px-4 flex items-center gap-2.5 border-b border-slate-100">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-600 to-teal-500 text-white flex items-center justify-center font-display font-bold text-xs shrink-0 shadow-md shadow-emerald-600/20">
            CM
          </div>
          <span className="font-display text-[13px] font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            ClairMedecine.Medded.dz
          </span>
        </div>

        <nav
          aria-label="Menu principal"
          className="flex-1 p-3 space-y-1 overflow-y-auto focus:outline-none"
        >
          {NAV_ITEMS.map(({ id, label, icon: Icon }, index) => {
            const active = section === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  desktopNavRefs.current[index] = el;
                }}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectSection(id)}
                onKeyDown={(e) =>
                  handleNavKeyDown(e, index, desktopNavRefs, NAV_ITEMS.length, {
                    activateOnMove: true,
                  })
                }
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 focus-visible:ring-offset-1 ${
                  active
                    ? 'text-white shadow-md shadow-emerald-600/20'
                    : 'text-slate-600 hover:bg-emerald-50/60 hover:text-emerald-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebarActiveBg"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500"
                  />
                )}
                <Icon className={`relative z-10 w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="relative z-10 truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 truncate">{actorName}</p>
            <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion
          </button>
          <p className="pt-2 border-t border-slate-100 text-[10px] leading-snug text-slate-400">
            © {new Date().getFullYear()} <span className="font-semibold text-slate-600">Berbara Mahfoudh</span>
            <br />
            Software Engineer · Theniet El Had
            <br />
            Copyright Reserved
          </p>
        </div>
      </aside>

      {/* Mobile drawer menu */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 backdrop-blur-[1px] flex">
          <div className="w-64 bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-14 px-4 flex items-center justify-between gap-2 border-b border-slate-100">
              <span className="font-display text-[13px] font-bold text-slate-900 truncate">ClairMedecine.Medded.dz</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 cursor-pointer"
                aria-label="Fermer le menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav aria-label="Menu mobile" className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map(({ id, label, icon: Icon }, index) => (
                <button
                  key={id}
                  ref={(el) => {
                    mobileNavRefs.current[index] = el;
                  }}
                  type="button"
                  aria-current={section === id ? 'page' : undefined}
                  onClick={() => selectSection(id, true)}
                  onKeyDown={(e) =>
                    handleNavKeyDown(e, index, mobileNavRefs, NAV_ITEMS.length, {
                      activateOnMove: false,
                      closeOnEscape: true,
                    })
                  }
                  className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/80 ${
                    section === id ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Déconnexion
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-8">
        {isAdmin && practitionerPreview === 'practitioner' && (
          <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 text-white px-4 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm">
            <div className="flex items-center gap-2 font-medium min-w-0">
              <Eye className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Aperçu Praticien actif — Console Éditeur et suppression de base masquées.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPractitionerPreview('activation')}
                className="px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Tester l’activation
              </button>
              <button
                type="button"
                onClick={() => setPractitionerPreview('mismatch')}
                className="px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-[11px] font-semibold cursor-pointer whitespace-nowrap hidden sm:inline-flex"
              >
                Tester blocage PC
              </button>
              <button
                type="button"
                onClick={() => setPractitionerPreview('off')}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-white text-amber-800 hover:bg-amber-50 text-[11px] font-bold cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3 h-3" />
                Revenir en mode Admin
              </button>
            </div>
          </div>
        )}
        {/* Top bar (compact on mobile to honor <= 15% sticky height cap) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir la navigation"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base lg:text-lg font-semibold text-slate-900 truncate">
              {currentMeta.title}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            {section !== 'agenda' && (
              <button
                type="button"
                onClick={() => setSection('agenda')}
                className="btn-vivid px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                Agenda partagé
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 lg:px-8 py-6">
          <p className="text-xs text-slate-500 mb-5 hidden sm:block">{currentMeta.subtitle}</p>
          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >

          {section === 'dashboard' && (
            <DashboardView
              patients={patients}
              appointments={appointments}
              invoices={invoices}
              prescriptions={prescriptions}
              reminders={reminders}
              onNavigate={setSection}
              onOpenPatient={(id) => {
                setSelectedPatientId(id);
                setSection('patients');
              }}
              onStartTeleconsult={(id) => {
                setSelectedTeleconsultId(id);
                setSection('teleconsult');
              }}
              onSeedDemo={handleSeedDemo}
              seeding={seeding}
            />
          )}

          {section === 'agenda' && (
            <AgendaView
              ownerId={user.uid}
              actorName={actorName}
              practitioners={practitioners}
              patients={patients}
              appointments={appointments}
              onOpenPatient={(id) => {
                setSelectedPatientId(id);
                setSection('patients');
              }}
              onStartTeleconsult={(id) => {
                setSelectedTeleconsultId(id);
                setSection('teleconsult');
              }}
              onOpenBillingFor={(appt) => {
                setBillingAppt(appt);
                setSection('billing');
              }}
              onNotify={notify}
            />
          )}

          {section === 'patients' && (
            <PatientsView
              ownerId={user.uid}
              actorName={actorName}
              patients={patients}
              practitioners={practitioners}
              selectedPatientId={selectedPatientId}
              onSelectPatient={setSelectedPatientId}
              onNotify={notify}
              onOpenPrescriptionFor={(id) => {
                setRxPatientId(id);
                setSection('prescriptions');
              }}
            />
          )}

          {section === 'mobile' && (
            <MobileRemindersView
              ownerId={user.uid}
              actorName={actorName}
              patients={patients}
              practitioners={practitioners}
              appointments={appointments}
              prescriptions={prescriptions}
              reminders={reminders}
              onStartTeleconsult={(id) => {
                setSelectedTeleconsultId(id);
                setSection('teleconsult');
              }}
              onNotify={notify}
            />
          )}

          {section === 'teleconsult' && (
            <TeleconsultView
              ownerId={user.uid}
              actorName={actorName}
              appointments={appointments}
              patients={patients}
              selectedAppointmentId={selectedTeleconsultId}
              onSelectAppointment={setSelectedTeleconsultId}
              onOpenPrescriptionFor={(id) => {
                setRxPatientId(id);
                setSection('prescriptions');
              }}
              onOpenBillingFor={(appt) => {
                setBillingAppt(appt);
                setSection('billing');
              }}
              onNotify={notify}
            />
          )}

          {section === 'prescriptions' && (
            <PrescriptionsView
              ownerId={user.uid}
              actorName={actorName}
              patients={patients}
              practitioners={practitioners}
              prescriptions={prescriptions}
              initialPatientId={rxPatientId}
              onNotify={notify}
            />
          )}

          {section === 'billing' && (
            <BillingView
              ownerId={user.uid}
              actorName={actorName}
              patients={patients}
              practitioners={practitioners}
              invoices={invoices}
              initialAppointment={billingAppt}
              onNotify={notify}
            />
          )}

          {section === 'rgpd' && (
            <RgpdView
              ownerId={user.uid}
              isAdmin={effectiveIsAdmin}
              patients={patients}
              auditLogs={auditLogs}
              userEmail={user.email || undefined}
              onNotify={notify}
            />
          )}

          {section === 'installer' && (
            <InstallerView
              uid={user.uid}
              userEmail={user.email || ''}
              isAdmin={effectiveIsAdmin}
              canPreviewPractitioner={isAdmin}
              onEnterPractitionerPreview={(mode, prefill) => {
                setPreviewPrefill(prefill || {});
                setPractitionerPreview(mode);
              }}
              onLicenseCleared={(licenseKey) => {
                setActiveLicense((prev) => (prev?.licenseKey === licenseKey ? null : prev));
              }}
              deviceHash={deviceHash}
              activeLicense={activeLicense}
              onNotify={notify}
            />
          )}

          {section === 'subscription' && (
            <SubscriptionView
              user={user}
              isAdmin={effectiveIsAdmin}
              activeLicense={activeLicense}
              onNotify={notify}
            />
          )}
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="max-w-[1280px] w-full mx-auto px-4 lg:px-8 pt-2 pb-4 text-center sm:text-left">
          <p className="text-[11px] text-slate-400 border-t border-slate-200/70 pt-3">
            © {new Date().getFullYear()} <strong className="font-semibold text-slate-600">Berbara Mahfoudh</strong> — Software Engineer · Theniet El Had · Copyright Reserved
          </p>
        </footer>
      </div>

      {/* Mobile Bottom Navigation Bar (4 primary thumb destinations) */}
      <nav
        aria-label="Navigation rapide mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 items-center"
      >
        {NAV_ITEMS.slice(0, 4).map(({ id, shortLabel, icon: Icon }, index) => {
          const active = section === id;
          return (
            <button
              key={id}
              ref={(el) => {
                bottomNavRefs.current[index] = el;
              }}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => selectSection(id)}
              onKeyDown={(e) =>
                handleNavKeyDown(e, index, bottomNavRefs, 4, {
                  activateOnMove: true,
                })
              }
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/80 ${
                active ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-16 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
          <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
          Mode hors ligne — Cache local actif
        </div>
      )}

      {/* Non-blocking Toast */}
      {toast && (
        <div className="fixed bottom-18 lg:bottom-6 right-4 lg:right-6 z-50 max-w-sm bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-lg shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ClinicApp />
      <Analytics />
    </ErrorBoundary>
  );
}
