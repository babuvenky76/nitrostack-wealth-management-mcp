/**
 * Wealth Management Resources
 * Static data for portfolio policies and market data
 */

import { ResourceDecorator as Resource, Injectable, ExecutionContext } from '@nitrostack/core';

@Injectable({ deps: [] })
export class WealthManagementResources {

    /**
     * Investment Compliance Policy
     * Resource: Read-only compliance guidelines
     */
    @Resource({
        uri: 'wealth://portfolio-policy',
        name: 'Standard Investment Policy (SIP)',
        description: 'The definitive regulatory guideline for asset allocation drift thresholds and risk compliance.'
    })
    async getPolicy(context: ExecutionContext) {
        return {
            version: '2026.1',
            driftThresholds: {
                equity: '5%',
                fixedIncome: '5%',
                alternative: '2%'
            },
            rebalanceWindow: 'Quarterly or on Breach',
            riskToleranceGuidelines: [
                'Conservative: 20-30% Equity Max',
                'Balanced: 50-60% Equity Max',
                'Aggressive: 80-90% Equity Max'
            ],
            complianceRequirement: 'Requires signature if drift exceeds 10%'
        };
    }

    /**
     * Daily Market Outlook
     * Resource: Simulated market sentiment for decision support
     */
    @Resource({
        uri: 'wealth://market-outlook',
        name: 'Institutional Market Outlook',
        description: 'Daily briefing on market trends from the Chief Investment Officer.'
    })
    async getOutlook(context: ExecutionContext) {
        return {
            sentiment: {
                equities: 'Neutral-Bullish',
                fixedIncome: 'Bearish (Rate hike expected)',
                commodities: 'Neutral'
            },
            keyTrends: [
                'Tech stocks rally on productivity gains',
                'Yield curve flattening affects bond values',
                'Inflation cooling faster than expected'
            ],
            recommendedAction: 'Favor large-cap equities; reduce long-duration bonds.'
        };
    }
}
