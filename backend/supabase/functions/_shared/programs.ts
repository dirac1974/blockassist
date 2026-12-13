// Placeholder program IDs from contracts/Anchor.toml (ADV-F-014); override per environment.
export const DEFAULT_PROGRAM_IDS = {
  escrow: "kC8zxFFhBG6ZegXFhciNVvcxoxSmdKjm1Dgpox9u1Q6",
  marketplace: "kCGgWSvectmkSHQbVSFT3bMY85b4kW2LREe8J1Tan5v",
  dispute: "kCLGnAmRLzKuESNXy59dmA5ry3c2ZKwP7RSfv5bj5LZ",
} as const;

export type ProgramName = keyof typeof DEFAULT_PROGRAM_IDS;
export type ProgramIds = Record<ProgramName, string>;

export function programIdsFromEnv(get: (k: string) => string | undefined): ProgramIds {
  return {
    escrow: get("ESCROW_PROGRAM_ID") || DEFAULT_PROGRAM_IDS.escrow,
    marketplace: get("MARKETPLACE_PROGRAM_ID") || DEFAULT_PROGRAM_IDS.marketplace,
    dispute: get("DISPUTE_PROGRAM_ID") || DEFAULT_PROGRAM_IDS.dispute,
  };
}
