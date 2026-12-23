import { describe, expect, it } from 'vitest';
import raw from '../src/data/golden-set.json';
import { DEFAULT_ASSUMPTIONS } from '../src/data/assumptions';
import { calculateRouting, STRATEGIES } from '../src/lib/routing-calc';
import { TASK_TYPES, validateGoldenSet } from '../src/lib/schema';

validateGoldenSet(raw);
const goldenSet = raw;
const run = (strategy: typeof STRATEGIES[number], monthlyRequests = 10_000) => calculateRouting({ goldenSet, strategy, monthlyRequests });

describe('synthetic-v1.0 schema', () => {
  it('has 40 unique cases and 10 per task type with complete tier results', () => {
    expect(goldenSet).toHaveLength(40);
    expect(new Set(goldenSet.map(c => c.id)).size).toBe(40);
    for (const task of TASK_TYPES) expect(goldenSet.filter(c => c.taskType === task)).toHaveLength(10);
    expect(() => validateGoldenSet(raw)).not.toThrow();
  });
  it.each([
    (x: typeof goldenSet) => { x[0].id = x[1].id; },
    (x: typeof goldenSet) => { x[0].results.small_llm.latencyMs = -1; },
    (x: typeof goldenSet) => { x[0].results.small_llm.failureMode = 'invented' as never; },
    (x: typeof goldenSet) => { x[0].results.small_llm.correct = false; },
    (x: typeof goldenSet) => { x[0].results.hybrid_router.route = []; },
    (x: typeof goldenSet) => { x[0].expectedDecision = 'unknown' as never; },
  ])('rejects malformed fixtures', mutate => {
    const copy = structuredClone(goldenSet); mutate(copy);
    expect(() => validateGoldenSet(copy)).toThrow();
  });
});

describe('routing economics and evaluation', () => {
  it.each(STRATEGIES)('scales %s cost linearly with volume', strategy => {
    expect(run(strategy, 10_000).monthlyCostUsd).toBeCloseTo(run(strategy, 1_000).monthlyCostUsd * 10, 10);
    expect(run(strategy, 100_000).monthlyCostUsd).toBeCloseTo(run(strategy).monthlyCostUsd * 10, 10);
    expect(run(strategy).monthlyCostKrw).toBeCloseTo(run(strategy).monthlyCostUsd * 1400);
  });
  it('computes frontier cost from editable token prices', () => {
    expect(run('all_frontier').monthlyCostUsd).toBeCloseTo(102);
    expect(run('all_frontier').costSavingsVsFrontier).toBe(0);
    expect(run('all_small').monthlyCostUsd).toBeCloseTo(3.04);
    const a = structuredClone(DEFAULT_ASSUMPTIONS);
    a.tiers.frontier_llm.inputUsdPerMillion = 6;
    a.usdToKrw = 1000;
    const m = calculateRouting({ goldenSet, strategy: 'all_frontier', assumptions: a });
    expect(m.monthlyCostUsd).toBeCloseTo(156);
    expect(m.monthlyCostKrw).toBeCloseTo(156_000);
  });
  it('sums every hybrid attempt, including small-to-frontier escalations', () => {
    const m = run('hybrid_router');
    // 8 small attempts and 16 frontier attempts across 40 equally weighted cases.
    expect(m.monthlyCostUsd).toBeCloseTo((8 * 0.000304 + 16 * 0.0102) / 40 * 10_000);
    expect(m.accuracy).toBe(38 / 40);
    expect(m.failureCounts).toEqual({ misclassified: 0, missing_citation: 2, hallucination: 0, refusal_failure: 0 });
    expect(m.projectedMonthlyFailures.missing_citation).toBe(500);
    expect(m.refusalCount).toBe(6);
    expect(m.hitlCount).toBe(5);
    expect(m.costSavingsVsFrontier).toBeCloseTo(1 - m.monthlyCostUsd / 102);
  });
  it('uses nearest-rank P95 and fixed synthetic latency independent of volume', () => {
    expect(run('all_frontier').averageLatencyMs).toBe(1680);
    expect(run('all_frontier').p95LatencyMs).toBe(1860);
    expect(run('all_frontier', 100_000).p95LatencyMs).toBe(1860);
    const single = calculateRouting({ goldenSet: [goldenSet[0]], strategy: 'all_small', monthlyRequests: 1 });
    expect(single.p95LatencyMs).toBe(450);
    expect(single.monthlyCostUsd).toBeCloseTo(0.000304);
  });
  it('keeps offline accuracy at zero traffic and returns null for zero baseline savings', () => {
    const m = run('all_frontier', 0);
    expect(m.monthlyCostUsd).toBe(0);
    expect(m.costSavingsVsFrontier).toBeNull();
    expect(m.accuracy).toBe(0.95);
    expect(Object.values(m.projectedMonthlyFailures).every(v => v === 0)).toBe(true);
    const a = structuredClone(DEFAULT_ASSUMPTIONS);
    a.tiers.frontier_llm.inputUsdPerMillion = a.tiers.frontier_llm.outputUsdPerMillion = 0;
    expect(calculateRouting({ goldenSet, strategy: 'all_small', assumptions: a }).costSavingsVsFrontier).toBeNull();
  });
  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid volume %s', n => {
    expect(() => run('all_rule', n)).toThrow();
  });
  it('rejects empty data and invalid assumptions', () => {
    expect(() => calculateRouting({ goldenSet: [], strategy: 'all_rule' })).toThrow();
    const a = structuredClone(DEFAULT_ASSUMPTIONS); a.usdToKrw = -1;
    expect(() => calculateRouting({ goldenSet, strategy: 'all_small', assumptions: a })).toThrow();
    a.usdToKrw = Infinity;
    expect(() => calculateRouting({ goldenSet, strategy: 'all_small', assumptions: a })).toThrow();
  });
  it('changes latency references and preserves inputs', () => {
    const a = structuredClone(DEFAULT_ASSUMPTIONS);
    const before = JSON.stringify(goldenSet);
    a.tiers.small_llm.baseLatencyMs += 100;
    expect(calculateRouting({ goldenSet, strategy: 'all_small', assumptions: a }).averageLatencyMs).toBe(run('all_small').averageLatencyMs + 100);
    expect(JSON.stringify(goldenSet)).toBe(before);
    expect(DEFAULT_ASSUMPTIONS.tiers.small_llm.baseLatencyMs).toBe(450);
  });
  it('matches baseline quality counts', () => {
    expect(run('all_rule').accuracy).toBe(18 / 40);
    expect(run('all_small').accuracy).toBe(27 / 40);
    expect(run('all_frontier').accuracy).toBe(38 / 40);
  });
});
