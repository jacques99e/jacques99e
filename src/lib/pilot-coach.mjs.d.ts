export function pilotCoachText(storeName: string): string;

export function runPilotCoach(
  db: {
    from: (table: string) => unknown;
    auth: { admin: { getUserById: (id: string) => Promise<unknown> } };
  },
  options?: { limit?: number; dryRun?: boolean; stopOnError?: boolean }
): Promise<{ sent: number; skipped: number; dryRun: boolean; names: string[]; error: string }>;
