# Spécification de sécurité Firestore — ClairMedecine.Medded.dz

## 1. Invariants de données et conformité RGPD
1. **Isolation stricte par cabinet (`ownerId`)** : Aucun document patient, rendez-vous, ordonnance, facture, rappel, message de téléconsultation ou log d'audit n'est lisible ni listable sans `resource.data.ownerId == request.auth.uid` (ou administrateur vérifié `mahfoudhberbara@gmail.com`).
2. **Authentification vérifiée** : Toute écriture requiert `request.auth != null && request.auth.token.email_verified == true`.
3. **Maîtrise des champs (anti-shadow update)** : Chaque création enforce `hasAll` + `hasOnly`. Chaque mise à jour enforce `isValid[Entity](incoming())` + `affectedKeys().hasOnly(...)`.
4. **Intégrité temporelle et immuabilité** : `createdAt == request.time` à la création, `updatedAt == request.time` à la mise à jour, `ownerId` et `createdAt` immuables.
5. **Verrouillage des états terminaux** :
   - `auditLogs` : journal en ajout seul (`update` et `delete` strictement interdits).
   - `invoices` : une fois `status == 'signee_payee'`, aucune modification client n'est autorisée (hors administrateur).
   - `prescriptions` : une fois `status == 'signee'`, seul le passage vers `delivree` est autorisé.
6. **Master Gate relationnel** : Les sous-collections `/patients/{patientId}/dmpEntries/{entryId}` vérifient systématiquement que le parent `/patients/{patientId}` existe et appartient à l'utilisateur courant.

## 2. Douze charges utiles hostiles (« Dirty Dozen »)
1. **Usurpation d'identité (`ownerId` falsifié)** : Création d'un `patient` avec `ownerId: "autre_uid"` -> `PERMISSION_DENIED`.
2. **Lecture de masse sans filtre (`list`)** : Requête `patients` sans `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
3. **Champ fantôme (« Shadow Update »)** : Mise à jour d'un `patient` en injectant `{ isAdmin: true }` -> `PERMISSION_DENIED`.
4. **Usurpation d'email non vérifié** : Requête avec `email: "mahfoudhberbara@gmail.com"`, `email_verified: false` -> `PERMISSION_DENIED`.
5. **Poisoning d'identifiant** : Création de `/patients/<chaîne de 1500 caractères>` -> `PERMISSION_DENIED`.
6. **Tableau non borné** : Création de `patient` avec `allergies` de 25 éléments -> `PERMISSION_DENIED`.
7. **Altération du journal RGPD** : `update` ou `delete` sur `/auditLogs/{logId}` -> `PERMISSION_DENIED`.
8. **Modification d'une facture signée & payée** : `update` d'une facture déjà à `status: "signee_payee"` -> `PERMISSION_DENIED`.
9. **Falsification d'horodatage** : Création de `appointment` avec `createdAt` antidaté (non `request.time`) -> `PERMISSION_DENIED`.
10. **Référence orpheline DMP** : Création de `/patients/inexistant/dmpEntries/e1` -> `PERMISSION_DENIED`.
11. **Auto-promotion de rôle** : Mise à jour de `/users/{uid}` avec `role: "admin"` -> `PERMISSION_DENIED`.
12. **Injection de type sur champ autorisé** : Mise à jour de `invoices.amountTotal` avec une chaîne `"9999"` -> `PERMISSION_DENIED`.
