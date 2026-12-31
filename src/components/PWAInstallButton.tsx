import React, { useState } from 'react';
import { Check, Copy, Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showBrowserGuide, setShowBrowserGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`btn-cobalt inline-flex items-center gap-1.5 font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        {compact ? 'Installer' : 'Installer sur cet ordinateur'}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share className="w-3.5 h-3.5" />
          Installer iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Installer sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                1. Touchez le bouton <strong>Partager</strong> dans la barre de Safari.<br />
                2. Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>.<br />
                3. Confirmez pour lancer ClairMedecine.Medded.dz en mode application.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="btn-vivid w-full py-2.5 text-xs font-semibold text-white rounded-xl cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (compact) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowBrowserGuide(true)}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer transition-colors"
      >
        <Download className="w-4 h-4" />
        Guide d’installation PC
      </button>

      {showBrowserGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 text-left">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900">
                Installer sur Windows (PC du cabinet)
              </h3>
              <button
                type="button"
                onClick={() => setShowBrowserGuide(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Votre navigateur actuel (ex. <strong>Firefox</strong>) ne propose pas le bouton d’installation directe en mode application bureau. Deux solutions simples :
            </p>
            <ol className="text-xs text-slate-700 space-y-2 list-decimal list-inside leading-relaxed">
              <li>
                <strong>Avec le fichier Windows</strong> : téléchargez <strong>Installer.bat</strong> ci-contre puis double-cliquez dessus (tout-en-un, crée le raccourci Bureau automatiquement).
              </li>
              <li>
                <strong>Avec Chrome ou Microsoft Edge</strong> : copiez le lien ci-dessous, ouvrez-le dans Chrome ou Edge, puis cliquez sur l’icône d’installation dans la barre d’adresse.
              </li>
            </ol>
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2">
              <code className="flex-1 text-[11px] text-emerald-800 truncate px-1">
                {typeof window !== 'undefined' ? window.location.origin : ''}
              </code>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copié' : 'Copier'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowBrowserGuide(false)}
              className="btn-vivid w-full py-2.5 text-xs font-semibold text-white rounded-xl cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </>
  );
};
