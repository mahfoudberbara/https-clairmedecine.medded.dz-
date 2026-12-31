import React from 'react';
import { ShieldCheck, Download, Lock } from 'lucide-react';
import type { AuditLog, Patient } from '../types';
import { AUDIT_ACTION_LABELS, downloadJsonFile } from '../lib/clinicUtils';
import { WipeDatabaseCard } from './WipeDatabaseCard';

interface RgpdViewProps {
  ownerId: string;
  isAdmin: boolean;
  patients: Patient[];
  auditLogs: AuditLog[];
  userEmail?: string;
  onNotify: (msg: string) => void;
}

export function RgpdView({ ownerId, isAdmin, patients, auditLogs, userEmail, onNotify }: RgpdViewProps) {
  const handleExportRegistry = () => {
    downloadJsonFile('ClairMedecine_Medded_Registre_Loi1807.json', {
      referentiel: 'Loi algérienne n° 18-07 (ANPDP) & Principes RGPD',
      exportedAt: new Date().toISOString(),
      referent: userEmail || 'praticien',
      nbDossiersPatients: patients.length,
      syntheseConsentements: {
        dmpAutorise: patients.filter((p) => p.consentDmp).length,
        smsAutorise: patients.filter((p) => p.consentSms).length,
        pushAutorise: patients.filter((p) => p.consentPush).length,
        teleconsultAutorise: patients.filter((p) => p.consentTeleconsult).length,
      },
      journalAuditCount: auditLogs.length,
      journalAudit: auditLogs.map((l) => ({
        date: l.timestampLabel,
        acteur: l.actorName,
        action: AUDIT_ACTION_LABELS[l.action],
        ressource: l.resourceLabel,
        details: l.details || '',
      })),
    });
    onNotify('Registre de conformité et journal d’audit exportés en JSON.');
  };

  return (
    <div className="space-y-6">
      {/* Compliance summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card-interactive bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>Cloisonnement des données</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">Isolation stricte par cabinet</p>
          <p className="text-xs text-slate-500 mt-1">
            Chaque fiche patient (Carte Chifa) et sous-dossier DMP est inaccessible sans authentification vérifiée et propriété explicite.
          </p>
        </div>

        <div className="card-interactive bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 mb-1.5">
            <Lock className="w-4 h-4" />
            <span>Intégrité documentaire</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">Journal d’audit immuable</p>
          <p className="text-xs text-slate-500 mt-1">
            Les entrées du journal Loi 18-07 / RGPD et les factures signées (DA) ne peuvent pas être modifiées ni supprimées par un client.
          </p>
        </div>

        <div className="card-interactive bg-gradient-to-br from-blue-600 to-sky-500 text-white rounded-2xl p-5 flex flex-col justify-between shadow-lg shadow-blue-600/20">
          <div>
            <p className="text-xs font-medium text-blue-100 mb-1">Droit à la portabilité (Loi 18-07 & Art. 20 RGPD)</p>
            <p className="text-sm font-bold">
              {patients.length} dossiers · {auditLogs.length} événements tracés
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportRegistry}
            className="mt-3 inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-blue-700 bg-white hover:bg-blue-50 rounded-lg cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Exporter le registre Loi 18-07
          </button>
        </div>
      </div>

      {/* Consent matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Registre des consentements patients
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500">
                <th className="py-3 px-6">Patient</th>
                <th className="py-3 px-4">Partage DMP</th>
                <th className="py-3 px-4">Rappels SMS</th>
                <th className="py-3 px-4">Notifications Push</th>
                <th className="py-3 px-6">Téléconsultation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patients.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Aucun patient enregistré.
                  </td>
                </tr>
              ) : (
                patients.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-6 font-semibold text-slate-900">
                      {p.firstName} {p.lastName}
                    </td>
                    <td className={`py-3 px-4 font-medium ${p.consentDmp ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {p.consentDmp ? 'Autorisé' : 'Refusé'}
                    </td>
                    <td className={`py-3 px-4 font-medium ${p.consentSms ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {p.consentSms ? 'Autorisé' : 'Refusé'}
                    </td>
                    <td className={`py-3 px-4 font-medium ${p.consentPush ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {p.consentPush ? 'Autorisé' : 'Refusé'}
                    </td>
                    <td className={`py-3 px-6 font-medium ${p.consentTeleconsult ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {p.consentTeleconsult ? 'Autorisé' : 'Refusé'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Journal d’audit des accès ({auditLogs.length})
          </h2>
          <span className="text-xs text-slate-500">Ajout uniquement · non modifiable</span>
        </div>
        <div className="divide-y divide-slate-100">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Aucune entrée d’audit enregistrée pour le moment.
            </div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="px-6 py-3.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {AUDIT_ACTION_LABELS[log.action]}
                    <span className="font-normal text-slate-400 mx-1.5">·</span>
                    <span className="font-medium text-slate-700">{log.resourceLabel}</span>
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    {log.actorName}
                    {log.details ? ` · ${log.details}` : ''}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                  {log.timestampLabel}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <WipeDatabaseCard ownerId={ownerId} isAdmin={isAdmin} onNotify={onNotify} />
    </div>
  );
}
