import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, update, tracer } = vi.hoisted(() => ({ findMany: vi.fn(), update: vi.fn(), tracer: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { evenement: { findMany, update } } }));
vi.mock("@/lib/llm-usage-sink", () => ({ instrumenterAppelSkadi: tracer }));

import { runAnalysis } from "./analysis.core";
import { _oublierListe } from "./claude";

const NOUVEAU = "claude-haiku-9";
const AVIS = [{ id: 1, type: "MARCHE", score_pertinence: 8, tags: ["terroir"], resume: "Marché alimentaire." }];
const REFLEXION = { type: "thinking", thinking: "", signature: "s" };

/** Vrai SDK, réseau remplacé. */
function api(stop_reason: string, content: unknown[]) {
  const demandes: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const json = (corps: unknown) => new Response(JSON.stringify(corps), { headers: { "content-type": "application/json" } });
    if (String(url instanceof Request ? url.url : url).includes("/v1/models")) {
      return json({ data: [{ id: NOUVEAU, type: "model" }], has_more: false, first_id: null, last_id: null });
    }
    const p = JSON.parse(String(init?.body));
    demandes.push(p);
    return json({ id: "m", type: "message", role: "assistant", model: p.model, stop_reason, stop_sequence: null, content, usage: { input_tokens: 5, output_tokens: 7 } });
  });
  return demandes;
}

describe("runAnalysis", () => {
  beforeEach(() => {
    _oublierListe();
    vi.stubEnv("ANTHROPIC_API_KEY", "cle-de-test");
    findMany.mockResolvedValue([{ id: 1, nom: "Marché", description: null, ville: "Orléans", departement: "45", region: null, siteWeb: null }]);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("lit l'avis après la réflexion et trace le modèle qui a répondu", async () => {
    const demandes = api("end_turn", [REFLEXION, { type: "text", text: `\`\`\`json\n${JSON.stringify(AVIS)}\n\`\`\`` }]);
    expect(await runAnalysis([1])).toEqual({ analyzed: 1, avgScore: 8 });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1 }, data: expect.objectContaining({ type: "MARCHE", scorePertinence: 8 }) }));
    expect(tracer).toHaveBeenCalledWith(expect.objectContaining({ model: NOUVEAU }));
    for (const refuse of ["temperature", "top_p", "top_k", "thinking", "tool_choice"]) expect(demandes[0]).not.toHaveProperty(refuse);
  });

  it("réponse coupée : coût tracé, rien d'écrit, erreur claire", async () => {
    api("max_tokens", [REFLEXION]);
    await expect(runAnalysis([1])).rejects.toThrow(/coupée/);
    expect(tracer).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });
});
