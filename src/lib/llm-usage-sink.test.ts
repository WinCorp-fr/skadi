import { describe, expect, it } from "vitest";
import { calculerCoutAppelEur } from "./llm-usage-sink";

const M = 1_000_000;

describe("coût d'un appel", () => {
  it("un modèle à venir prend le tarif de sa famille, un ancien garde le sien", () => {
    expect(calculerCoutAppelEur("claude-haiku-6", M, M, 0, 0, "api_direct")).toBeCloseTo(0.6 * 0.92, 9);
    expect(calculerCoutAppelEur("claude-haiku-4-5-20251001", M, M, 0, 0, "api_direct")).toBeCloseTo(6 * 0.92, 9);
    expect(calculerCoutAppelEur("claude-sonnet-5-6", 0, 0, M, 0, "api_direct")).toBeCloseTo(0.1 * 0.92, 9);
  });
  it("famille inconnue : non mesurable, jamais zéro", () => {
    expect(calculerCoutAppelEur("autre-modele", M, M, 0, 0, "api_direct")).toBeNull();
  });
});
