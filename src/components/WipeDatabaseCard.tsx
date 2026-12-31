import React, { useState } from 'react';
import { Trash2, AlertTriangle, X } from 'lucide-react';
import { wipeEntireDatabase } from '../lib/wipeData';

interface WipeDatabaseCardProps {
  ownerId: string;
  isAdmin: boolean;
  onNotify: (msg: string) => void;
}

export function WipeDatabaseCard({ ownerId, isAdmin, onNotify }: WipeDatabaseCardProps) {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [includeLicenses, setIncludeLicenses] = useState(false);
  const [wiping, setWiping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirmWipe = async () => {
    if (confirmText.trim().toUpperCase() !== 'VIDER') return;
    setWiping(true);
    setError(null);
    try {
      const result = await wipeEntireDatabase({
        ownerId,
        isAdmin,
        includeLicenses,
      });
      setOpen(false);
      setConfirmText('');
      setIncludeLicenses(false);
      onNotify(
        `Base de données vidée avec succès (${result.deletedCount} enregistrement(s) supprimé(s)).`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de vider complètement la base de données.'
      );
    } finally {
      setWiping(false);
    }
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <>
      <div className="bg-white border border-rose-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-700">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Zone d’administration critique</span>
          </div>
          <h3 className="font-display text-sm font-bold text-slate-900">
            Vider toute la base de données
          </h3>
          <p className="text-xs text-slate-500 max-w-2xl">
            Supprime définitivement tous les praticiens, patients, notes DMP, rendez-vous, ordonnances, factures, rappels, messages de téléconsultation et journaux d’audit de la base Firestore.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setConfirmText('');
            setOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Trash2 className="w-4 h-4" />
          Vider la base
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-rose-200 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-rose-100 bg-rose-50/70 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-rose-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                Suppression irréversible
              </h3>
              <button
                type="button"
                onClick={() => !wiping && setOpen(false)}
                className="p-1 text-rose-400 hover:text-rose-700 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Cette action effacera immédiatement <strong>toutes les données médicales et administratives</strong> enregistrées dans la base Firestore. Cette opération ne peut pas être annulée.
              </p>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeLicenses}
                  onChange={(e) => setIncludeLicenses(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-slate-700">
                  Supprimer aussi toutes les clés de licence mono-cabinet (<span className="font-mono">cabinetLicenses</span>)
                </span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tapez <span className="font-mono text-rose-700">VIDER</span> pour confirmer
                </label>
                <input
                  type="text"
                  autoFocus
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="VIDER"
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl uppercase focus:border-rose-500 focus:outline-none"
                />
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={wiping}
                  onClick={() => setOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl cursor-pointer disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={wiping || confirmText.trim().toUpperCase() !== 'VIDER'}
                  onClick={handleConfirmWipe}
                  className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {wiping ? 'Suppression en cours...' : 'Confirmer et tout vider'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
