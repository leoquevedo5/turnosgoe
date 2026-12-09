import {
  computeMetrics,
  generateSchedule,
  runChecks,
  validateProposal,
  type CheckResult,
  type Metrics,
  type Proposal,
  type RulesConfig,
  type Schedule,
  type Validation,
} from "@rotation/engine";

export interface Analysis {
  proposal: Proposal;
  validation: Validation;
  schedule: Schedule;
  check: CheckResult;
  metrics: Metrics;
  from: string;
  to: string;
}

export type AnalysisResult = ({ ok: true } & Analysis) | { ok: false; error: string; validation: Validation };

export function analyse(p: Proposal, from: string, to: string, rules: RulesConfig, sanSalvador: boolean): AnalysisResult {
  const validation = validateProposal(p);
  try {
    const schedule = generateSchedule(p, to);
    const check = runChecks(schedule, from, to, rules);
    const metrics = computeMetrics(schedule, { from, to, holidays: { sanSalvador } });
    return { ok: true, proposal: p, validation, schedule, check, metrics, from, to };
  } catch (e) {
    return { ok: false, error: (e as Error).message, validation };
  }
}
