import type { DistrictConfig, ResolvedDistrictConfig, Result } from "./config.js";
import type { SchoolSchedule } from "./timetable.js";

// Replay the deterministic prefix, then change the last decision that still
// has alternatives. Each attempt has its own placements and staffing state.
export class PeriodChoices {
  private depth = 0;
  private readonly decisions: { index: number; count: number }[] = [];

  choose(options: number[]) {
    if (options.length < 2) return options[0];
    const choice = this.decisions[this.depth] ??= { index: 0, count: options.length };
    this.depth++;
    return options[choice.index];
  }

  advance() {
    this.depth = 0;
    while (this.decisions.length) {
      const last = this.decisions.at(-1)!;
      if (++last.index < last.count) return true;
      this.decisions.pop();
    }
    return false;
  }
}

export function searchPeriods(
  settings: NonNullable<DistrictConfig["scheduling"]>,
  schedules: SchoolSchedule[] | undefined,
  plan: (trial: SchoolSchedule[], choices: PeriodChoices) => Result<ResolvedDistrictConfig>
): Result<ResolvedDistrictConfig> {
  const limit = settings.maxAttempts ?? { fast: 4, balanced: 32, thorough: 256 }[settings.strategy ?? "balanced"];
  const choices = new PeriodChoices();
  for (let attempt = 1; ; attempt++) {
    const trial: SchoolSchedule[] = [];
    const result = plan(trial, choices);
    if (result.valid) {
      schedules?.push(...trial);
      return result;
    }
    const conflict = result.diagnostics.find(d => d.code === "schedule_conflict" || d.code === "teacher_travel" ||
      (d.code === "teacher_workload" && d.path?.startsWith("sharedTeachers")));
    if (!conflict || !choices.advance()) return result;
    if (attempt === limit) return { valid: false, diagnostics: [{
      ...conflict, code: "search_exhausted",
      message: `Stopped after ${limit} timetable attempts with alternatives remaining. Increase scheduling.maxAttempts. Last conflict: ${conflict.message}`
    }] };
  }
}
