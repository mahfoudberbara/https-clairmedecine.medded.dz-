import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  ArrowRight,
  Calendar,
  Video,
  FileText,
  Receipt,
  Database,
  Download,
} from 'lucide-react';
import type {
  AppSection,
  Appointment,
  Invoice,
  Patient,
  Prescription,
  Reminder,
} from '../types';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUS_TONE,
  downloadCsvFile,
  formatCurrency,
  formatFrenchDate,
  getDateOffsetISO,
  getTodayISO,
} from '../lib/clinicUtils';

interface DashboardViewProps {
  patients: Patient[];
  appointments: Appointment[];
  invoices: Invoice[];
  prescriptions: Prescription[];
  reminders: Reminder[];
  onNavigate: (section: AppSection) => void;
  onOpenPatient: (patientId: string) => void;
  onStartTeleconsult: (appointmentId: string) => void;
  onSeedDemo: () => void;
  seeding: boolean;
}

export function DashboardView({
  patients,
  appointments,
  invoices,
  prescriptions,
  reminders,
  onNavigate,
  onOpenPatient,
  onStartTeleconsult,
  onSeedDemo,
  seeding,
}: DashboardViewProps) {
  const today = getTodayISO();

  const metrics = useMemo(() => {
    const todayAppts = appointments.filter((a) => a.date === today && a.status !== 'annule');
    const teleconsults = appointments.filter((a) => a.mode === 'teleconsultation' && a.status !== 'annule');
    const paidTotal = invoices
      .filter((i) => i.status === 'signee_payee')
      .reduce((sum, i) => sum + i.amountTotal, 0);
    const pendingTotal = invoices
      .filter((i) => i.status === 'emise' || i.status === 'en_retard' || i.status === 'brouillon')
      .reduce((sum, i) => sum + i.amountTotal, 0);
    const mobileBookings = appointments.filter((a) => a.mobileBooked).length;
    const completedCount = appointments.filter((a) => a.status === 'termine').length;
    const cancelledCount = appointments.filter((a) => a.status === 'annule').length;
    const activeTotal = appointments.length - cancelledCount;
    const attendanceRate =
      appointments.length > 0 ? Math.round((activeTotal / appointments.length) * 100) : 0;
    return {
      todayCount: todayAppts.length,
      teleconsultCount: teleconsults.length,
      paidTotal,
      pendingTotal,
      mobileBookings,
      completedCount,
      cancelledCount,
      attendanceRate,
      sentReminders: reminders.filter((r) => r.status === 'envoye_simule' || r.status === 'lu').length,
    };
  }, [appointments, invoices, reminders, today]);

  const handleExportAnalytics = () => {
    downloadCsvFile('ClairMedecine_Medded_Synthese_Activite.csv', [
      ['Indicateur', 'Valeur'],
      ['Rendez-vous aujourd’hui', metrics.todayCount],
      ['Dossiers patients actifs', patients.length],
      ['Consentements DMP actifs', patients.filter((p) => p.consentDmp).length],
      ['Réservations via mobile', metrics.mobileBookings],
      ['Téléconsultations actives', metrics.teleconsultCount],
      ['Taux de maintien RDV (%)', metrics.attendanceRate],
      ['Honoraires encaissés (DA)', metrics.paidTotal.toFixed(2)],
      ['Honoraires en attente (DA)', metrics.pendingTotal.toFixed(2)],
      ['Rappels envoyés (simulé)', metrics.sentReminders],
    ]);
  };

  const weeklyActivity = useMemo(() => {
    const days: { label: string; presentiel: number; teleconsultation: number }[] = [];
    for (let i = -3; i <= 3; i += 1) {
      const iso = getDateOffsetISO(i);
      const dayAppts = appointments.filter((a) => a.date === iso && a.status !== 'annule');
      const d = new Date(iso + 'T12:00:00');
      days.push({
        label: d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }),
        presentiel: dayAppts.filter((a) => a.mode === 'presentiel').length,
        teleconsultation: dayAppts.filter((a) => a.mode === 'teleconsultation').length,
      });
    }
    return days;
  }, [appointments]);

  const revenueByAct = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of invoices) {
      map.set(inv.actCode, (map.get(inv.actCode) || 0) + inv.amountTotal);
    }
    return Array.from(map.entries()).map(([code, total]) => ({
      code,
      total: Number(total.toFixed(2)),
    }));
  }, [invoices]);

  const upcomingQueue = useMemo(() => {
    return [...appointments]
      .filter((a) => a.status !== 'annule' && a.status !== 'termine')
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .slice(0, 5);
  }, [appointments]);

  if (patients.length === 0) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-2xl mx-auto my-8 shadow-lg shadow-slate-900/5"
      >
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center mx-auto mb-4 shadow-lg shadow-emerald-500/25">
          <Database className="w-7 h-7" />
        </div>
        <h2 className="font-display text-xl font-bold text-slate-900 mb-2">
          Votre espace ClairMedecine.Medded.dz est prêt
        </h2>
        <p className="text-sm text-slate-600 mb-6 max-w-md mx-auto leading-relaxed">
          Créez vos premiers patients ou chargez des données algériennes réalistes (3 praticiens à Alger, 4 dossiers CNAS/CASNOS, ordonnance chronique et factures en DA) pour tester immédiatement chaque module.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onSeedDemo}
            disabled={seeding}
            className="btn-vivid px-5 py-2.5 text-sm font-semibold text-white rounded-xl cursor-pointer disabled:opacity-60"
          >
            {seeding ? 'Initialisation en cours...' : 'Charger les données Algérie (DZD)'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors cursor-pointer"
          >
            Créer un patient manuellement
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Vivid Animated KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.04, duration: 0.3 }}
          className="card-interactive bg-white border border-slate-200/80 rounded-2xl p-5"
        >
          <p className="text-xs font-medium text-emerald-700 mb-1.5">Rendez-vous aujourd’hui</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {metrics.todayCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {metrics.mobileBookings} via mobile
            </span>
          </div>
          <div className="h-1 w-full bg-emerald-100 rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full w-3/4" />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.09, duration: 0.3 }}
          className="card-interactive bg-white border border-slate-200/80 rounded-2xl p-5"
        >
          <p className="text-xs font-medium text-blue-700 mb-1.5">Dossiers patients actifs</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {patients.length}
            </span>
            <span className="text-xs text-blue-700 tabular-nums">
              {patients.filter((p) => p.consentDmp).length} DMP actifs
            </span>
          </div>
          <div className="h-1 w-full bg-blue-100 rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-blue-600 to-sky-400 rounded-full w-4/5" />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.14, duration: 0.3 }}
          className="card-interactive bg-gradient-to-br from-emerald-600 to-teal-600 text-white rounded-2xl p-5 shadow-lg shadow-emerald-600/20"
        >
          <p className="text-xs font-medium text-emerald-100 mb-1.5">Recettes encaissées (DA)</p>
          <div className="flex flex-col gap-0.5">
            <span className="font-display text-2xl font-bold tabular-nums">
              {formatCurrency(metrics.paidTotal)}
            </span>
            <span className="text-xs text-emerald-100 tabular-nums">
              {formatCurrency(metrics.pendingTotal)} en attente
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.19, duration: 0.3 }}
          className="card-interactive bg-white border border-slate-200/80 rounded-2xl p-5"
        >
          <p className="text-xs font-medium text-indigo-700 mb-1.5">Téléconsultations & rappels</p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums">
              {metrics.teleconsultCount}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {metrics.sentReminders} rappels envoyés
            </span>
          </div>
          <div className="h-1 w-full bg-indigo-100 rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-indigo-500 to-sky-400 rounded-full w-2/3" />
          </div>
        </motion.div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Activité des consultations (7 jours)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Présentiel et téléconsultations synchronisés avec l’agenda partagé
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium">
              <span className="text-emerald-700">Présentiel</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-blue-600">Téléconsultation</span>
            </div>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={weeklyActivity} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradPresentiel" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="gradTele" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 8px 24px rgba(15,23,42,0.08)',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="presentiel"
                  name="Présentiel"
                  stroke="#059669"
                  strokeWidth={2.5}
                  fill="url(#gradPresentiel)"
                />
                <Area
                  type="monotone"
                  dataKey="teleconsultation"
                  name="Téléconsultation"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  fill="url(#gradTele)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200/80 rounded-2xl p-6 flex flex-col">
          <div className="mb-5">
            <h2 className="font-display text-base font-bold text-slate-900">
              Recettes par acte (DA)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Répartition en dinars algériens
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueByAct} margin={{ top: 8, right: 4, left: -6, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradBarDz" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#059669" />
                    <stop offset="100%" stopColor="#0EA5E9" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="code"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(v) => formatCurrency(Number(v ?? 0))}
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="total" name="Montant" fill="url(#gradBarDz)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Upcoming queue + Quick shortcuts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Prochains rendez-vous
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Ouvrir l’agenda
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {upcomingQueue.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Aucun rendez-vous à venir. Planifiez un créneau dans l’agenda partagé.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingQueue.map((appt) => (
                <div
                  key={appt.id}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                        {formatFrenchDate(appt.date)} · {appt.startTime}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">/</span>
                      <span className={`text-xs font-medium ${APPOINTMENT_STATUS_TONE[appt.status]}`}>
                        {APPOINTMENT_STATUS_LABELS[appt.status]}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                      {appt.patientName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {appt.practitionerName} · {appt.reason}
                      {appt.mode === 'teleconsultation' ? ' · Téléconsultation' : ' · Cabinet'}
                      {appt.mobileBooked ? ' · Réservé sur mobile' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenPatient(appt.patientId)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      DMP
                    </button>
                    {appt.mode === 'teleconsultation' && (
                      <button
                        type="button"
                        onClick={() => onStartTeleconsult(appt.id)}
                        className="btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-md whitespace-nowrap cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Salle vidéo
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Summary & Quick actions */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Actions rapides
          </h2>
          <div className="divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className="w-full py-3 flex items-center justify-between text-left hover:text-teal-700 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800">
                <Calendar className="w-4 h-4 text-slate-400" />
                Planifier un rendez-vous
              </span>
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('prescriptions')}
              className="w-full py-3 flex items-center justify-between text-left hover:text-teal-700 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800">
                <FileText className="w-4 h-4 text-slate-400" />
                Rédiger une ordonnance ({prescriptions.length})
              </span>
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="w-full py-3 flex items-center justify-between text-left hover:text-teal-700 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium text-slate-800">
                <Receipt className="w-4 h-4 text-slate-400" />
                Émettre et signer une facture
              </span>
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </button>
          </div>
          <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1.5">
            <div className="flex justify-between">
              <span>Taux de maintien des RDV</span>
              <span className="font-mono text-slate-800 tabular-nums">{metrics.attendanceRate} %</span>
            </div>
            <div className="flex justify-between">
              <span>Consentement SMS actif</span>
              <span className="font-mono text-slate-800 tabular-nums">
                {patients.filter((p) => p.consentSms).length}/{patients.length}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Consentement Notifications Push</span>
              <span className="font-mono text-slate-800 tabular-nums">
                {patients.filter((p) => p.consentPush).length}/{patients.length}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Factures signées et payées</span>
              <span className="font-mono text-slate-800 tabular-nums">
                {invoices.filter((i) => i.status === 'signee_payee').length}/{invoices.length}
              </span>
            </div>
            <button
              type="button"
              onClick={handleExportAnalytics}
              className="mt-3 w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter la synthèse (CSV)
            </button>
            {!patients.some((p) => p.id.includes('-dz')) && (
              <button
                type="button"
                onClick={onSeedDemo}
                disabled={seeding}
                className="btn-vivid mt-2 w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Chargement...' : 'Charger les données Algérie (DZD)'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
