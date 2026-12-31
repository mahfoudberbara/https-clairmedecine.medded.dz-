import React from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Calendar, FileText, Video, Lock } from 'lucide-react';
import { PRACTITIONER_ASSETS } from '../lib/clinicUtils';

interface AuthGateProps {
  onSignIn: () => void;
  loading: boolean;
  error?: string | null;
}

export function AuthGate({ onSignIn, loading, error }: AuthGateProps) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 lg:p-8">
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-5xl w-full bg-white border border-slate-200/80 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-2xl shadow-slate-900/10"
      >
        {/* Left: Calm architectural clinic photo with vivid emerald-cobalt scrim */}
        <div className="lg:col-span-6 relative min-h-[280px] lg:min-h-[580px] bg-slate-900 overflow-hidden">
          <img
            src={PRACTITIONER_ASSETS.clinicRoom}
            alt="Cabinet médical moderne à Alger"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover lg:h-full"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-emerald-950/90 via-slate-950/40 to-blue-950/30" />
          <div className="absolute inset-x-0 bottom-0 p-8 text-white">
            <motion.p
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15, duration: 0.4 }}
              className="text-xs font-semibold tracking-wide text-emerald-300 mb-2"
            >
              Conçu pour les médecins en Algérie
            </motion.p>
            <motion.h2
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22, duration: 0.4 }}
              className="font-display text-2xl font-semibold leading-snug text-balance mb-4"
            >
              Gérez votre cabinet avec agilité, facturation en DA (DZD) et conformité Loi 18-07.
            </motion.h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs text-slate-100">
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Agenda partagé & mobile</span>
              </div>
              <div className="flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>CNAS / CASNOS & Chifa</span>
              </div>
              <div className="flex items-center gap-2">
                <Video className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Téléconsultation vidéo</span>
              </div>
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>Audit ANPDP (Loi 18-07)</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Clean vibrant sign-in panel */}
        <div className="lg:col-span-6 p-8 lg:p-12 flex flex-col justify-between bg-white">
          <div>
            <div className="flex items-center gap-3 mb-10">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white flex items-center justify-center font-display font-bold text-sm shadow-lg shadow-emerald-600/25">
                CM
              </div>
              <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
                ClairMedecine.Medded.dz
              </span>
            </div>

            <h1 className="font-display text-3xl font-bold text-slate-900 tracking-tight text-balance mb-3">
              Gestion de cabinet médical en Algérie
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed mb-8">
              Connectez-vous pour accéder à vos dossiers patients cloisonnés, votre agenda synchronisé avec l’application mobile, les ordonnances CNOM, la facturation en dinars algériens (DA) avec Carte Chifa et la traçabilité Loi 18-07.
            </p>

            {error && (
              <div className="mb-6 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="btn-vivid w-full h-12 rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              {loading ? 'Connexion en cours...' : 'Continuer avec Google'}
            </button>
          </div>

          <div className="pt-8 mt-8 border-t border-slate-100 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Données chiffrées et isolées par espace cabinet. Conforme aux principes de protection des données de santé (Loi algérienne 18-07 / ANPDP & RGPD).
              </p>
            </div>
            <p className="text-[11px] text-slate-400 text-center lg:text-left">
              © {new Date().getFullYear()} <strong className="font-semibold text-slate-600">Berbara Mahfoudh</strong> — Software Engineer · Theniet El Had · Copyright Reserved
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
