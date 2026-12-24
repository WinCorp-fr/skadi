import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DUREE_LISTE_MS, _oublierListe, choisirDernier, demander, texteReponse } from "./claude";

const VALIDE = "claude-haiku-5-5";
const NOUVEAU = "claude-haiku-6";
const DEMANDE = { max_tokens: 16, messages: [{ role: "user" as const, content: "x" }] };

/** Vrai SDK, réseau remplacé : `refus` donne le code HTTP rendu par modèle. */
function api(refus: Record<string, number> = {}, listeOk = true) {
  const demandes: Array<{ model: string }> = [];
  let lectures = 0;
  const rendre = (status: number, corps: unknown) =>
    new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });
  const client = new Anthropic({
    apiKey: "cle-de-test",
    maxRetries: 0,
    fetch: async (url, init) => {
      if (String(url).includes("/v1/models")) {
        lectures++;
        return listeOk
          ? rendre(200, { data: [{ id: NOUVEAU, type: "model" }], has_more: false, first_id: null, last_id: null })
          : rendre(500, {});
      }
      const p = JSON.parse(String(init?.body));
      demandes.push(p);
      if (refus[p.model]) return rendre(refus[p.model], { type: "error", error: { type: "invalid_request_error", message: "non" } });
      return rendre(200, {
        id: "m", type: "message", role: "assistant", model: p.model, stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: "[]" }],
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    },
  });
  return { client, demandes, lectures: () => lectures };
}

describe("dernier modèle disponible", () => {
  beforeEach(() => {
    _oublierListe();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("choisit la même famille, jamais plus ancien, jamais un nom hors forme", () => {
    expect(choisirDernier(["claude-opus-9", "claude-haiku-5-6", "claude-haiku-5-10-20270101", "claude-haiku-4-5"], VALIDE)).toBe("claude-haiku-5-10-20270101");
    expect(choisirDernier(["claude-haiku-9-preview", "claude-haiku-latest"], VALIDE)).toBe(VALIDE);
  });

  it("sert le dernier, liste lue une seule fois", async () => {
    const a = api();
    const r = await demander(a.client, VALIDE, DEMANDE);
    await demander(a.client, VALIDE, DEMANDE);
    expect(r.model).toBe(NOUVEAU);
    expect(texteReponse(r)).toBe("[]");
    expect(a.lectures()).toBe(1);
  });

  it("relit la liste après une journée", async () => {
    const a = api();
    await demander(a.client, VALIDE, DEMANDE);
    const demain = Date.now() + DUREE_LISTE_MS + 1;
    vi.spyOn(Date, "now").mockReturnValue(demain);
    await demander(a.client, VALIDE, DEMANDE);
    expect(a.lectures()).toBe(2);
  });

  it.each([400, 403, 404])("refus %i du nouveau : même demande servie par le validé, alerte", async (statut) => {
    const a = api({ [NOUVEAU]: statut });
    expect((await demander(a.client, VALIDE, DEMANDE)).model).toBe(VALIDE);
    expect(a.demandes.map((d) => d.model)).toEqual([NOUVEAU, VALIDE]);
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("une panne n'est pas un refus : pas de second envoi", async () => {
    const a = api({ [NOUVEAU]: 529 });
    await expect(demander(a.client, VALIDE, DEMANDE)).rejects.toThrow();
    expect(a.demandes).toHaveLength(1);
  });

  it("liste illisible ou modèle figé : modèle validé", async () => {
    expect((await demander(api({}, false).client, VALIDE, DEMANDE)).model).toBe(VALIDE);
    _oublierListe();
    vi.stubEnv("SKADI_MODELE_FIGE", "1");
    expect((await demander(api().client, VALIDE, DEMANDE)).model).toBe(VALIDE);
  });
});

describe("lecture de la réponse", () => {
  const reponse = (stop_reason: string, content: unknown[]) => ({ model: VALIDE, stop_reason, content }) as unknown as Anthropic.Message;
  it.each([
    ["max_tokens", [{ type: "text", text: "[{" }], /coupée/],
    ["refusal", [], /déclinée/],
    ["end_turn", [{ type: "thinking", thinking: "" }], /aucun texte/],
  ])("%s : erreur explicite", (arret, contenu, motif) => {
    expect(() => texteReponse(reponse(arret, contenu))).toThrow(motif);
  });
});
