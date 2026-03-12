/**
 * Governing rules for HNI wealth recommendations.
 * These organizational policies constrain how the wealth analyzer suggests rebalances.
 */

export type RiskProfile = 'conservative' | 'balanced' | 'aggressive';

export type GoverningRuleType =
    | 'rebalance_threshold_pct'   // Only recommend rebalance when |drift| > value
    | 'min_trade_pct'             // Don't suggest trades that move less than value% of portfolio
    | 'max_single_position_pct'   // No single position above value%
    | 'asset_class_min'           // Min allocation for category (per risk profile)
    | 'asset_class_max';         // Max allocation for category (per risk profile)

export interface GoverningRule {
    ruleId: string;
    name: string;
    description: string;
    ruleType: GoverningRuleType;
    /** Applies to these risk profiles; empty = all */
    riskProfiles: RiskProfile[];
    /** Numeric constraint (e.g. 5 for 5%, 25 for 25%) */
    value: number;
    /** For asset_class_*: category (equity, fixed-income, cash, alternative) */
    category?: string;
    active: boolean;
}

export interface ResolvedRules {
    rebalanceThresholdPct: number;
    minTradePct: number;
    maxSinglePositionPct: number;
    categoryBounds: Record<string, { min: number; max: number }>;
    ruleDescriptions: string[];
}

/** Default bounds by risk profile when no rule in DB (fallback). */
export const DEFAULT_CATEGORY_BOUNDS: Record<RiskProfile, Record<string, { min: number; max: number }>> = {
    conservative: { equity: { min: 20, max: 40 }, 'fixed-income': { min: 45, max: 70 }, cash: { min: 5, max: 15 }, alternative: { min: 0, max: 10 } },
    balanced: { equity: { min: 40, max: 60 }, 'fixed-income': { min: 25, max: 45 }, cash: { min: 5, max: 15 }, alternative: { min: 0, max: 10 } },
    aggressive: { equity: { min: 60, max: 85 }, 'fixed-income': { min: 10, max: 25 }, cash: { min: 5, max: 15 }, alternative: { min: 0, max: 15 } }
};

const DEFAULT_REBAL_THRESHOLD_PCT = parseInt(process.env.WEALTH_DEFAULT_REBAL_THRESHOLD_PCT || '5');
const DEFAULT_MIN_TRADE_PCT = parseInt(process.env.WEALTH_DEFAULT_MIN_TRADE_PCT || '1');
const DEFAULT_MAX_SINGLE_POSITION_PCT = parseInt(process.env.WEALTH_DEFAULT_MAX_SINGLE_POSITION_PCT || '25');

/** Resolve raw governing rules from DB into a single ResolvedRules for a risk profile. */
export function resolveGoverningRules(rules: GoverningRule[], riskProfile: RiskProfile): ResolvedRules {
    const applies = (r: GoverningRule) => r.active && (r.riskProfiles.length === 0 || r.riskProfiles.includes(riskProfile));
    const rebalanceThresholdPct = rules.find(r => applies(r) && r.ruleType === 'rebalance_threshold_pct')?.value ?? DEFAULT_REBAL_THRESHOLD_PCT;
    const minTradePct = rules.find(r => applies(r) && r.ruleType === 'min_trade_pct')?.value ?? DEFAULT_MIN_TRADE_PCT;
    const maxSinglePositionPct = rules.find(r => applies(r) && r.ruleType === 'max_single_position_pct')?.value ?? DEFAULT_MAX_SINGLE_POSITION_PCT;

    const categoryBounds: Record<string, { min: number; max: number }> = { ...DEFAULT_CATEGORY_BOUNDS[riskProfile] };
    for (const r of rules.filter(applies)) {
        if (r.ruleType === 'asset_class_min' && r.category) {
            if (!categoryBounds[r.category]) categoryBounds[r.category] = { min: 0, max: 100 };
            categoryBounds[r.category].min = r.value;
        }
        if (r.ruleType === 'asset_class_max' && r.category) {
            if (!categoryBounds[r.category]) categoryBounds[r.category] = { min: 0, max: 100 };
            categoryBounds[r.category].max = r.value;
        }
    }

    const ruleDescriptions = rules.filter(applies).map(r => `${r.name}: ${r.description}`);
    return { rebalanceThresholdPct, minTradePct, maxSinglePositionPct, categoryBounds, ruleDescriptions };
}
