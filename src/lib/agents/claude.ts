/**
 * Appel à Claude : dernier modèle disponible de la famille, réponse lue ou refusée.
 *
 * Le modèle du code est le modèle VALIDÉ : plancher et repli. Le modèle servi est le plus récent de
 * la même famille, lu dans la liste d'Anthropic au plus une fois par jour. Si le nouveau refuse une
 * demande (réglage qu'il n'admet plus, accès non ouvert), elle est rejouée une fois sur le validé,
 * avec une alerte. `SKADI_MODELE_FIGE=1` s'en tient au modèle validé.
 */

import Anthropic from "@anthropic-ai/sdk";

export const DUREE_LISTE_MS = 24 * 60 * 60_000;
export const DELAI_APRES_ECHEC_MS = 10 * 60_000;
const ATTENTE_LISTE_MS = 5_000;

/** Place de sortie : un plafond, pas un coût. Les modèles actuels y comptent leur réflexion. */
export const MAX_TOKENS_REPONSE = 16_000;

/** Versions publiées seulement : ni aperçu, ni variante, ni nom inconnu. */
const FORME = /^claude-(opus|sonnet|haiku)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/;

function lireVersion(id: string): { famille: string; rang: number } | null {
  const m = FORME.exec(id);
  return m ? { famille: m[1], rang: Number(m[2]) * 100 + Number(m[3] ?? 0) } : null;
}

/** Le plus récent de la famille du modèle validé, jamais plus ancien que lui. */
export function choisirDernier(ids: readonly string[], valide: string): string {
  let version = lireVersion(valide);
  let meilleur = valide;
  if (!version) return valide;
  for (const id of ids) {
    const candidat = lireVersion(id);
    if (candidat && candidat.famille === version.famille && candidat.rang > version.rang) {
      meilleur = id;
      version = candidat;
    }
  }
  return meilleur;
}

let liste: { ids: readonly string[] | null; relireA: number } = { ids: null, relireA: 0 };

async function resoudreModele(client: Anthropic, valide: string): Promise<string> {
  if (process.env.SKADI_MODELE_FIGE === "1") return valide;
  if (Date.now() >= liste.relireA) {
    try {
      const page = await client.models.list({ limit: 1000 }, { timeout: ATTENTE_LISTE_MS, maxRetries: 0 });
      liste = { ids: page.data.map((m) => m.id), relireA: Date.now() + DUREE_LISTE_MS };
    } catch {
      // Une liste illisible n'empêche jamais un appel : dernier résultat connu, sinon le validé.
      liste = { ids: liste.ids, relireA: Date.now() + DELAI_APRES_ECHEC_MS };
      console.warn("[claude] liste des modèles illisible, nouvel essai dans 10 minutes.");
    }
  }
  return liste.ids ? choisirDernier(liste.ids, valide) : valide;
}

type Demande = Omit<Anthropic.MessageCreateParamsNonStreaming, "model">;

/** Envoie la demande au dernier modèle de la famille de `valide`, sinon à `valide`. */
export async function demander(client: Anthropic, valide: string, demande: Demande): Promise<Anthropic.Message> {
  const servi = await resoudreModele(client, valide);
  try {
    return await client.messages.create({ ...demande, model: servi });
  } catch (error) {
    const statut = error instanceof Anthropic.APIError ? error.status : undefined;
    if (servi === valide || (statut !== 400 && statut !== 403 && statut !== 404)) throw error;
    const reponse = await client.messages.create({ ...demande, model: valide });
    console.error(
      `[claude] ALERTE : ${servi} refuse une demande (HTTP ${statut}) que ${valide} accepte. Demande servie par ${valide}, le code est à adapter au nouveau modèle.`
    );
    return reponse;
  }
}

const ARRETS: Record<string, string> = {
  max_tokens: "réponse coupée avant la fin",
  model_context_window_exceeded: "demande trop longue pour le modèle",
  refusal: "demande déclinée par le modèle",
};

/** Texte de la réponse, blocs lus par type. Coupée, déclinée ou vide : erreur explicite. */
export function texteReponse(reponse: Anthropic.Message): string {
  const texte = reponse.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const raison = ARRETS[reponse.stop_reason ?? ""] ?? (texte.trim() === "" ? "aucun texte rendu" : null);
  if (raison) throw new Error(`[claude] Réponse inexploitable (${reponse.model}) : ${raison}`);
  return texte;
}

/** Réservé aux tests. */
export function _oublierListe(): void {
  liste = { ids: null, relireA: 0 };
}
