/**
 * Wealth Management Prompts
 * AI-driven templates to communicate rebalancing logic to clients
 */

import { PromptDecorator as Prompt, Injectable, ExecutionContext } from '@nitrostack/core';

@Injectable({ deps: [] })
export class WealthManagementPrompts {

    /**
     * Explain Rebalancing to Client
     * Prompt: Translates complex trade logic into friendly client emails
     */
    @Prompt({
        name: 'explain-rebalance-rationale',
        title: 'Client Rebalance Explanation Generator',
        description: 'Generates a customer-friendly explanation for proposed portfolio trades.',
        arguments: [
            { name: 'clientName', description: 'Name of the client', required: true },
            { name: 'riskProfile', description: 'Client\'s risk profile (conservative/balanced/aggressive)', required: true },
            { name: 'driftSummary', description: 'Brief summary of asset drift', required: true }
        ]
    })
    async explainRebalance(args: { clientName: string; riskProfile: string; driftSummary: string }, context: ExecutionContext) {
        return {
            messages: [
                {
                    role: 'system',
                    content: `You are a professional Relationship Manager at Sterling Wealth. Your task is to explain portfolio rebalancing in a way that builds trust and clarity.`
                },
                {
                    role: 'user',
                    content: `Draft a personal email to ${args.clientName} explaining why we need to rebalance their ${args.riskProfile} portfolio. The current drift is: "${args.driftSummary}". Ensure you highlight how this aligns with their long-term goals and our focus on risk management.`
                }
            ]
        };
    }

    /**
     * Investment Risk Summary
     * Prompt: Rapid analysis for Relationship Managers
     */
    @Prompt({
        name: 'summarize-investment-risk',
        title: 'RM Portfolio Risk Analyzer',
        description: 'Generates a internal risk briefing over a specific client portfolio.',
        arguments: [
            { name: 'portfolioData', description: 'Raw portfolio and asset data', required: true }
        ]
    })
    async summarizeRisk(args: { portfolioData: any }, context: ExecutionContext) {
        return {
            messages: [
                {
                    role: 'system',
                    content: `You are a Senior Risk Officer. Analyze portfolio data for compliance, exposure and drift risks. Provide actionable internal bullets for the Relationship Manager.`
                },
                {
                    role: 'user',
                    content: `Analyze this portfolio data and identify the top 3 risks for the current quarter: ${JSON.stringify(args.portfolioData)}`
                }
            ]
        };
    }
}
