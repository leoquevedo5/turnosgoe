import { dayNum, generateSchedule, isoOf, runChecks, type Proposal, type RulesConfig } from "@rotation/engine";

type Request = { sequence: number; proposals: Proposal[]; from: string | null; to: string | null; preset: "5w" | "1y" | "10y" | "custom"; rules: RulesConfig };
self.onmessage = (event: MessageEvent<Request>) => {
  const { sequence, proposals, from, to, preset, rules } = event.data;
  const days = { "5w": 35, "1y": 364, "10y": 3654 };
  const result: Record<string, { errors: number }> = {};
  for (const proposal of proposals) {
    try {
      const first = from ?? proposal.analysisFrom ?? proposal.startDate ?? "2027-01-04";
      const last = preset === "custom" ? (to && to >= first ? to : isoOf(dayNum(first) + 363)) : isoOf(dayNum(first) + days[preset] - 1);
      result[proposal.id] = { errors: runChecks(generateSchedule(proposal, last), first, last, rules).errors };
    } catch { result[proposal.id] = { errors: -1 }; }
  }
  self.postMessage({ sequence, result });
};
