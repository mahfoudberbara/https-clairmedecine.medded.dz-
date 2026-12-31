import React, { useMemo, useState } from 'react';
import {
  Plus,
  Download,
  PenTool,
  X,
  ShieldCheck,
  Printer,
} from 'lucide-react';
import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Appointment, Invoice, Patient, PaymentMethod, Practitioner } from '../types';
import {
  ACT_CATALOG,
  downloadCsvFile,
  formatCurrency,
  formatFullDateLabel,
  formatNowTimestampLabel,
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_TONE,
  logAuditEvent,
  safeId,
  sha256Hex,
  truncate,
} from '../lib/clinicUtils';
import { SignaturePad } from './SignaturePad';

interface BillingViewProps {
  ownerId: string;
  actorName: string;
  patients: Patient[];
  practitioners: Practitioner[];
  invoices: Invoice[];
  initialAppointment?: Appointment | null;
  onNotify: (msg: string) => void;
}

export function BillingView({
  ownerId,
  actorName,
  patients,
  practitioners,
  invoices,
  initialAppointment,
  onNotify,
}: BillingViewProps) {
  const [showCreate, setShowCreate] = useState(Boolean(initialAppointment));
  const [signingInvoice, setSigningInvoice] = useState<Invoice | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  const [sigData, setSigData] = useState('');
  const [sigPaymentMethod, setSigPaymentMethod] = useState<PaymentMethod>('Carte Chifa / CIB');
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'emise' | 'signee_payee' | 'brouillon'>('all');

  const [form, setForm] = useState({
    patientId: initialAppointment?.patientId || patients[0]?.id || '',
    practitionerName: initialAppointment?.practitionerName || practitioners[0]?.name || actorName,
    actCode: initialAppointment?.mode === 'teleconsultation' ? 'TC' : 'CG',
    tiersPayant: true,
    paymentMethod: 'Carte Chifa / CIB' as PaymentMethod,
  });

  const selectedAct = ACT_CATALOG.find((a) => a.code === form.actCode) || ACT_CATALOG[0];
  // Barème indicatif algérien CNAS / CASNOS : 80 % pris en charge, 20 % ticket modérateur patient
  const amoPart = Number((selectedAct.price * 0.8).toFixed(2));
  const amcPart = Number((selectedAct.price - amoPart).toFixed(2));

  const totals = useMemo(() => {
    const encaisse = invoices
      .filter((i) => i.status === 'signee_payee')
      .reduce((s, i) => s + i.amountTotal, 0);
    const attente = invoices
      .filter((i) => i.status === 'emise' || i.status === 'en_retard' || i.status === 'brouillon')
      .reduce((s, i) => s + i.amountTotal, 0);
    const tiers = invoices
      .filter((i) => i.tiersPayant)
      .reduce((s, i) => s + i.amoPart, 0);
    return { encaisse, attente, tiers };
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'all') return invoices;
    return invoices.filter((i) => i.status === statusFilter);
  }, [invoices, statusFilter]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const patient = patients.find((p) => p.id === form.patientId);
    if (!patient) return;
    setSaving(true);
    try {
      const id = safeId('inv');
      const num = `FAC-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 8999))}`;
      await setDoc(doc(collection(db, 'invoices'), id), {
        ownerId,
        invoiceNumber: num,
        patientId: patient.id,
        patientName: truncate(`${patient.firstName} ${patient.lastName}`, 160),
        practitionerName: truncate(form.practitionerName, 120),
        ...(initialAppointment?.id ? { appointmentId: initialAppointment.id } : {}),
        dateLabel: formatFullDateLabel(),
        actCode: selectedAct.code,
        actLabel: truncate(selectedAct.label, 160),
        amountTotal: selectedAct.price,
        amoPart,
        amcPart,
        tiersPayant: form.tiersPayant,
        paymentMethod: form.paymentMethod,
        status: 'emise',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowCreate(false);
      onNotify(`Facture ${num} (${formatCurrency(selectedAct.price)}) émise.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'invoices');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signingInvoice || !sigData) {
      onNotify('Veuillez tracer la signature électronique avant validation.');
      return;
    }
    setSaving(true);
    try {
      const signedAtLabel = formatNowTimestampLabel();
      const hash = await sha256Hex(
        `${signingInvoice.invoiceNumber}|${signingInvoice.patientId}|${signingInvoice.amountTotal}|${signedAtLabel}|${sigData.slice(0, 80)}`
      );
      await updateDoc(doc(db, 'invoices', signingInvoice.id), {
        status: 'signee_payee',
        paymentMethod: sigPaymentMethod,
        signatureData: sigData,
        signatureHash: hash,
        signedAtLabel,
        updatedAt: serverTimestamp(),
      });
      await logAuditEvent({
        ownerId,
        actorName,
        action: 'signature_facture',
        resourceType: 'Facture',
        resourceId: signingInvoice.id,
        resourceLabel: `${signingInvoice.invoiceNumber} · ${signingInvoice.patientName}`,
        details: `Facture signée électroniquement et verrouillée (${hash}).`,
      });
      setSigningInvoice(null);
      setSigData('');
      onNotify(`Facture ${signingInvoice.invoiceNumber} signée électroniquement et verrouillée.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `invoices/${signingInvoice.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const rows: (string | number | boolean)[][] = [
      ['Numéro', 'Date', 'Patient', 'Praticien', 'Acte', 'Total (DA)', 'Part CNAS/CASNOS (DA)', 'Part patient (DA)', 'Tiers payant Chifa', 'Statut', 'Empreinte'],
      ...invoices.map((i) => [
        i.invoiceNumber,
        i.dateLabel,
        i.patientName,
        i.practitionerName,
        `${i.actCode} - ${i.actLabel}`,
        i.amountTotal.toFixed(2),
        i.amoPart.toFixed(2),
        i.amcPart.toFixed(2),
        i.tiersPayant ? 'Oui' : 'Non',
        INVOICE_STATUS_LABELS[i.status],
        i.signatureHash || '',
      ]),
    ];
    downloadCsvFile('ClairMedecine_Medded_Facturation.csv', rows);
    onNotify('Export comptable CSV (DA) téléchargé.');
  };

  return (
    <div className="space-y-6">
      {/* Vivid KPI summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card-interactive bg-gradient-to-br from-emerald-600 to-teal-600 text-white rounded-2xl p-5 shadow-lg shadow-emerald-600/15">
          <p className="text-xs font-medium text-emerald-100">Total encaissé et signé</p>
          <p className="font-display text-2xl font-bold tabular-nums mt-1">
            {formatCurrency(totals.encaisse)}
          </p>
        </div>
        <div className="card-interactive bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-amber-700">En attente de règlement</p>
          <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {formatCurrency(totals.attente)}
          </p>
        </div>
        <div className="card-interactive bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-blue-700">Part CNAS / CASNOS (Chifa)</p>
          <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {formatCurrency(totals.tiers)}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['all', 'Toutes'],
                ['emise', 'Émises'],
                ['signee_payee', 'Signées'],
                ['brouillon', 'Brouillons'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              disabled={patients.length === 0}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nouvelle facture
            </button>
          </div>
        </div>

        {/* Invoices table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500">
                <th className="py-3 px-6">Facture</th>
                <th className="py-3 px-4">Patient</th>
                <th className="py-3 px-4">Acte médical</th>
                <th className="py-3 px-4 text-right">Montant (DA)</th>
                <th className="py-3 px-4 text-right">CNAS/CASNOS · Patient</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-6 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Aucune facture dans cette catégorie.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-6">
                      <p className="font-mono font-semibold text-slate-900">{inv.invoiceNumber}</p>
                      <p className="text-[11px] text-slate-500">{inv.dateLabel}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{inv.patientName}</p>
                      <p className="text-[11px] text-slate-500">{inv.practitionerName}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-mono font-semibold text-slate-800">{inv.actCode}</span>
                      <span className="text-slate-500 ml-1.5">{inv.actLabel}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatCurrency(inv.amountTotal)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-[11px] text-slate-600 tabular-nums">
                      {formatCurrency(inv.amoPart)} / {formatCurrency(inv.amcPart)}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className={`font-medium ${INVOICE_STATUS_TONE[inv.status]}`}>
                        {INVOICE_STATUS_LABELS[inv.status]}
                      </p>
                      {inv.signatureHash && (
                        <p className="text-[10px] font-mono text-slate-400 flex items-center gap-1 mt-0.5">
                          <ShieldCheck className="w-3 h-3 text-teal-700" />
                          {inv.signatureHash.slice(0, 12)}…
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {inv.status !== 'signee_payee' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSigningInvoice(inv);
                            setSigPaymentMethod(inv.paymentMethod);
                            setSigData('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          <PenTool className="w-3 h-3" />
                          Signer & encaisser
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setReceiptInvoice(inv)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-white rounded-md whitespace-nowrap cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          Reçu signé
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Invoice Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">Émettre une facture</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateInvoice} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Patient</label>
                <select
                  value={form.patientId}
                  onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                  className="w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Acte conventionné</label>
                <select
                  value={form.actCode}
                  onChange={(e) => setForm({ ...form, actCode: e.target.value })}
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {ACT_CATALOG.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.label} ({formatCurrency(a.price)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-700">Part CNAS / CASNOS (80 %)</span>
                  <span className="font-mono font-medium tabular-nums">{formatCurrency(amoPart)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-700">Ticket modérateur patient (20 %)</span>
                  <span className="font-mono font-medium tabular-nums">{formatCurrency(amcPart)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-emerald-200 font-semibold text-slate-900">
                  <span>Montant total (DA)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedAct.price)}</span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.tiersPayant}
                    onChange={(e) => setForm({ ...form, tiersPayant: e.target.checked })}
                  />
                  Tiers payant Chifa
                </label>
                <select
                  value={form.paymentMethod}
                  onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
                  className="h-9 px-2.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Carte Chifa / CIB">Carte Chifa / CIB</option>
                  <option value="Edahabia / BaridiMob">Edahabia / BaridiMob</option>
                  <option value="Espèces">Espèces</option>
                  <option value="Chèque">Chèque</option>
                  <option value="Virement CCP">Virement CCP</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {saving ? 'Émission...' : 'Créer la facture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Electronic Signature Modal */}
      {signingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Signature électronique · {signingInvoice.invoiceNumber}
              </h3>
              <button
                type="button"
                onClick={() => setSigningInvoice(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSignature} className="p-6 space-y-4">
              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  Patient : <strong className="text-slate-900">{signingInvoice.patientName}</strong>
                </p>
                <p>
                  Montant à valider :{' '}
                  <strong className="font-mono text-slate-900">{formatCurrency(signingInvoice.amountTotal)}</strong>
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mode de règlement</label>
                <select
                  value={sigPaymentMethod}
                  onChange={(e) => setSigPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full h-10 px-3 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Carte Chifa / CIB">Carte Chifa / CIB</option>
                  <option value="Edahabia / BaridiMob">Edahabia / BaridiMob</option>
                  <option value="Espèces">Espèces</option>
                  <option value="Chèque">Chèque</option>
                  <option value="Virement CCP">Virement CCP</option>
                </select>
              </div>
              <SignaturePad value={sigData} onChange={setSigData} height={140} />
              <p className="text-[11px] text-slate-500">
                Une fois signée, cette facture est verrouillée en base de données avec une empreinte cryptographique SHA-256.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSigningInvoice(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving || !sigData}
                  className="btn-vivid px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {saving ? 'Signature...' : 'Valider et verrouiller'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Printable Signed Invoice Receipt Modal */}
      {receiptInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="print-area bg-white border border-slate-200 rounded-xl w-full max-w-lg p-7 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="font-display text-lg font-bold text-emerald-700">ClairMedecine.Medded.dz</p>
                <p className="text-xs text-slate-500">{receiptInvoice.practitionerName}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Note d’honoraires acquittée · Algérie</p>
              </div>
              <div className="text-right">
                <p className="font-mono text-xs font-semibold text-slate-900">{receiptInvoice.invoiceNumber}</p>
                <p className="text-[11px] text-slate-500">{receiptInvoice.dateLabel}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-slate-500">Patient</p>
                <p className="font-semibold text-slate-900 mt-0.5">{receiptInvoice.patientName}</p>
              </div>
              <div>
                <p className="text-slate-500">Mode de règlement</p>
                <p className="font-semibold text-slate-900 mt-0.5">{receiptInvoice.paymentMethod}</p>
              </div>
            </div>

            <div className="border-y border-slate-200 py-4 space-y-2 text-xs">
              <div className="flex justify-between font-medium text-slate-900">
                <span>
                  {receiptInvoice.actCode} — {receiptInvoice.actLabel}
                </span>
                <span className="font-mono tabular-nums">{formatCurrency(receiptInvoice.amountTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Part CNAS / CASNOS (80 %)</span>
                <span className="font-mono tabular-nums">{formatCurrency(receiptInvoice.amoPart)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Ticket modérateur patient (20 %)</span>
                <span className="font-mono tabular-nums">{formatCurrency(receiptInvoice.amcPart)}</span>
              </div>
              <div className="flex justify-between text-slate-500 pt-1">
                <span>Tiers payant Chifa</span>
                <span>{receiptInvoice.tiersPayant ? 'Appliqué' : 'Non appliqué'}</span>
              </div>
            </div>

            <div className="flex items-end justify-between gap-4">
              <div className="text-[10px] font-mono text-slate-500 space-y-1">
                <p className="flex items-center gap-1 text-emerald-700 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Document signé et verrouillé
                </p>
                <p>Empreinte SHA-256 : {receiptInvoice.signatureHash || '—'}</p>
                <p>Horodatage : {receiptInvoice.signedAtLabel || receiptInvoice.dateLabel}</p>
              </div>
              {receiptInvoice.signatureData && (
                <img
                  src={receiptInvoice.signatureData}
                  alt="Signature électronique"
                  className="h-14 object-contain"
                />
              )}
            </div>

            <div className="no-print flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReceiptInvoice(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimer / PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
