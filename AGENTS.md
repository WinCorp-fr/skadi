# skadi : consignes pour les agents (Claude Code, Codex)

Prospection de foires et marchés pour un client fromager basé à Gien (45). Application Next.js et collecte Python (`scraper/`). Nom de code Yggdrasil : Skadi, déesse de la chasse, royaume Muspelheim (veille et R&D).

## Hors ligne : conditions d'un retour

L'application n'est plus en ligne depuis le 25/12/2026 (WinCorp a quitté Vercel, projet supprimé). Avant toute remise en ligne :

1. une connexion obligatoire sur les pages et les routes `/api` (l'application n'en a aucune) ;
2. un hébergement choisi par Tan.

Le code garde des réglages écrits pour Vercel (`vercel.json`, lots de 5 et délais calés sur 60 s, `VERCEL_URL` dans `src/lib/actions/prospection.ts`) : les revoir au moment du choix de l'hébergement, pas avant.

## Niveaux de protection

- **Demander à Tan avant de modifier** : `.env` (secrets SMTP, clés API, `DATABASE_URL`).
- **Ne pas éditer à la main** : `src/generated/prisma/`, produit par `npx prisma generate`.
- **Stable, vérifier les régressions** :
  - `prisma/schema.prisma` : rester cohérent avec `scraper/src/models.py`.
  - `src/lib/prisma.ts` : contient le correctif IPv4 (ERR-F04), ne pas le simplifier.
- **Méthode imposée** : `src/components/ui/` se modifie par `npx shadcn@latest add` uniquement.

## Commandes

- Application : `npm test` (vitest, Prisma simulé), `npm run lint`, `npm run build`.
- Collecte : `cd scraper && python -m pytest tests`.

## Règles métier

- Catégories : FOIRE_MEDIEVALE, MARCHE, FOIRE_ARTISANALE, SALON, BROCANTE, AUTRE
- Pipeline : DECOUVERT → INTERESSE → PROSPECTION → RESERVE → CONFIRME → TERMINE → ARCHIVE
- Événements passés : archivés automatiquement, visibles dans `/archives` uniquement. `/evenements` et `/calendrier` : futurs non archivés uniquement.
- ANNUEL = ponctuel dans l'exercice (pas de `nextOccurrence`).
- Coût carburant = distance × 2 × (conso / 100) × prix_litre
- Seuil de rentabilité = coût_total / (1 - marge_cible / 100)
- IA : catégorisation et note de pertinence uniquement, par lots de 15, avec le modèle économique posé dans `src/lib/agents/analysis.core.ts`.
- Emails : jamais envoyés sans validation manuelle (brouillon → prêt → envoyer).
- Dédoublonnage de la collecte :
  - même empreinte (nom normalisé + ville + date_debut) = doublon exact, ignoré ;
  - sinon ressemblance nom + ville (seuil 85), départagée par la date : dates éloignées (> 30 jours, `dedup_same_edition_days`) = autre édition, insérée ; marché hebdomadaire de même nom, même ville, même jour de semaine = déjà connu, ignoré ; dates proches = doute, inséré « à revoir » (colonnes `doublon_possible_de_id` et `doublon_score`, ou note texte si la migration `db/migrations/20261121_fiches_a_revoir.up.sql` n'est pas appliquée) et détaillé au journal de la collecte ;
  - un événement ressemblant n'est jamais écarté sans trace.
- Fiche « À revoir » : pastille et filtre dans `/evenements`, encadré sur la fiche avec « Ce n'est pas un doublon » (efface le signal) et « C'est un doublon » (archive ; l'empreinte reste en base, donc la fiche ne revient pas). Supprimer une fiche signalée est refusé côté serveur. Guide : `docs/fiches-a-revoir.md`.
- Signal « à revoir » = `doublon_score IS NOT NULL` : il survit à la suppression de la fiche ressemblante (`ON DELETE SET NULL` sur le lien).
- Base sans historique Prisma (pas de `prisma/migrations/`) : migrations en SQL brut dans `db/migrations/` (`.up.sql` et `.down.sql`), appliquées par le connecteur Supabase sur feu vert, AVANT le déploiement de l'application qui lit les nouvelles colonnes.

## Conventions et erreurs connues

- Next.js 14 App Router, React 18, TypeScript strict, Tailwind 3 (pas v4).
- Pages dynamiques (base de données) : `export const dynamic = "force-dynamic"` et try/catch.
- Import Prisma : `from "@/generated/prisma/client"` (pas `@/generated/prisma`).
- **ERR-F01** : les composants shadcn/ui v4 (base-ui, pas Radix) n'ont pas `asChild`. Mettre un `<Link>` autour du `<Button>`.
- **ERR-F02** : `globals.css` garde les directives `@tailwind base/components/utilities` avec variables HSL (Tailwind 3, alors que shadcn v4 importe à la façon de la v4).
- **ERR-F03** : Prisma 7 exige un adaptateur : `new PrismaClient({ adapter: new PrismaPg(pool, { schema: "foires" }) })`.
- **ERR-F04** : un hébergeur qui résout les noms en IPv6 d'abord (constaté sur Vercel) n'atteint pas Supabase en IPv4. `src/lib/prisma.ts` force `family: 4` en modifiant `net.Socket.prototype.connect` avant l'import de `pg`. Ce correctif agit encore à chaque connexion : le garder, et ne le retirer qu'après un essai de connexion réussi sans lui sur le nouvel hébergement.
- **ERR-F05** : MaxClientsInSessionMode avec le pooler Supabase en mode session. Utiliser le mode transaction, port 6543, avec `max: 1` dans le Pool pg en production.
- **ERR-F06** : une variable système `DATABASE_URL` l'emporte sur le `.env` du scraper. La passer explicitement.
- **ERR-F07** : asyncpg avec le pooler en mode transaction lève DuplicatePreparedStatement. Garder `statement_cache_size=0`.
- **ERR-F08** : Playwright perturbe la pile réseau de Windows. Ouvrir la connexion à la base AVANT de lancer Playwright.

## Code Review Rules

### Pas de mise en ligne sans connexion
Signaler toute configuration de déploiement ajoutée tant que les pages et les routes `/api` n'exigent pas d'authentification.

### Aucun envoi automatique
Un email ne part que d'une validation manuelle. Signaler tout chemin qui envoie depuis un brouillon ou un traitement planifié.

### Rien d'écarté sans trace
Signaler toute modification du dédoublonnage qui ignore un événement ressemblant sans l'inscrire au journal de la collecte ou en « à revoir ».

### Connexion à la base
Signaler la disparition du correctif IPv4 (ERR-F04), de `max: 1` en production (ERR-F05) ou de `statement_cache_size=0` (ERR-F07).

## Spec-Driven Development

Cadre : `SPEC-DRIVEN-DEVELOPMENT.md` du dépôt saga. Specs dans `specs/`, modèle `specs/_SPEC-TEMPLATE.md`.

## À faire

1. Session de tests de l'interface avec le client (toutes les pages, pipeline, envoi d'email, templates).
2. Géocoder les événements restants sans coordonnées (une cinquantaine au 02/04/2026).
3. Export PDF des rapports, si le client en a besoin.
4. Authentification : condition de toute remise en ligne (voir plus haut).
