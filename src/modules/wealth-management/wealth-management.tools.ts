/**
 * Wealth Management MCP Tool — Controller
 *
 * Exposes a single consolidated MCP tool ("Wealth Portfolio Manager") with five
 * actions for High-Net-Worth portfolio management:
 *
 *   1. List Customers     — Browse / search client portfolios (MongoDB full-text)
 *   2. Health Analysis     — Allocation drift, AI recommendations & governing rules
 *   3. Simulate Rebalance  — Adjust targets, validate & model optimal trades
 *   4. Execute Rebalance   — Confirm and fill rebalance orders (guarded: manager+)
 *   5. Smart Research       — Semantic research via MongoDB vector embeddings
 *
 * The Studio left panel shows Action + Client ID; all interactive search,
 * filtering, and research queries are handled inside the portfolio-health widget.
 *
 * NitroStack features demonstrated:
 *   @Tool, @Widget, @Cache, @UseGuards, @RateLimit, @UseFilters, @UsePipes, emitEvent
 */

import {
    ToolDecorator as Tool,
    Widget,
    ExecutionContext,
    Injectable,
    z,
    RateLimit,
    UseGuards,
    UseFilters,
    UsePipes,
    Cache,
    emitEvent
} from '@nitrostack/core';

import { WealthManagementService } from './wealth-management.service.js';
import { WealthExceptionFilter } from '../../common/filters/index.js';
import { ClientIdValidationPipe } from '../../common/pipes/index.js';
import { WealthExecuteGuard } from './wealth-execute.guard.js';
import { SEEDED_CLIENT_IDS } from '../../common/utils/index.js';

const ACTIONS = [
    'List Customers \u2014 Browse all client portfolios with search & filters',
    'Health Analysis \u2014 Allocation drift, AI recommendations & governing rules',
    'Simulate Rebalance \u2014 Adjust targets, validate & model optimal trades',
    'Execute Rebalance \u2014 Confirm and fill rebalance orders',
    'Smart Research \u2014 AI-powered investment research via MongoDB vector search'
] as const;

const wealthManagementInputSchema = z.object({
    'Action': z.enum(ACTIONS).describe('Select an action'),
    'Client ID': z.string().optional()
        .describe('e.g. client-IND-001, client-US-001, client-TECH-001')
}).passthrough();

type WealthManagementInput = {
    Action: string;
    'Client ID'?: string;
    searchText?: string;
    riskProfile?: string;
    currency?: string;
    includeFacets?: boolean;
    query?: string;
};

function resolveAction(raw: string): string {
    const key = raw.split('\u2014')[0]?.trim().toLowerCase().replace(/\s+/g, '_');
    return key || raw;
}

@Injectable({ deps: [WealthManagementService] })
export class WealthManagementTools {
    constructor(private wealthService: WealthManagementService) {
        process.stderr.write('💎 Wealth Management Tools Initialized (Protocol Safe)\n');
    }

    @Tool({
        name: 'Wealth Portfolio Manager',
        title: '💎 Wealth Portfolio Manager',
        description: 'Portfolio analytics and smart rebalancing for High-Net-Worth clients. Select an action from the dropdown to get started.',
        inputSchema: wealthManagementInputSchema
    })
    @Widget('portfolio-health')
    @Cache({ ttl: parseInt(process.env.WEALTH_CACHE_TTL || '300'), key: (input: unknown) => `wealth:${(input as any)['Action']}:${(input as any)['Client ID'] || ''}:${(input as any).query || ''}:${(input as any).searchText || ''}:${(input as any).riskProfile || ''}:${(input as any).currency || ''}` })
    @UseGuards(WealthExecuteGuard)
    @RateLimit({ requests: parseInt(process.env.WEALTH_RATE_LIMIT_REQUESTS || '60'), window: process.env.WEALTH_RATE_LIMIT_WINDOW || '5m' })
    @UseFilters(WealthExceptionFilter)
    @UsePipes(ClientIdValidationPipe)
    async run(input: WealthManagementInput, context: ExecutionContext) {
        const rawAction = input['Action'] || (input as any).action;
        const action = resolveAction(rawAction);
        const rawClientId = input['Client ID'] || (input as any).clientId;
        const clientId = rawClientId ? rawClientId.trim() : undefined;
        const { searchText, riskProfile, currency, includeFacets = true, query } = input;

        try {
            if (action === 'smart_research') {
                const browseK = parseInt(process.env.WEALTH_RESEARCH_TOP_K_BROWSE || '12');
                const searchK = parseInt(process.env.WEALTH_RESEARCH_TOP_K || '8');
                const queryStr = query?.trim() || '';

                // Priority 1: Check portfolio data (database) first
                let resolvedClientId: string | null = null;
                const clientIdMatch = queryStr.match(/client-[A-Za-z]+-\d+/i);
                if (clientIdMatch) {
                    resolvedClientId = clientIdMatch[0];
                } else if (clientId) {
                    resolvedClientId = clientId;
                } else if (queryStr) {
                    resolvedClientId = await this.wealthService.findClientIdByQuery(queryStr);
                }

                let portfolioInsight: string | null = null;
                if (resolvedClientId) {
                    portfolioInsight = await this.wealthService.generatePortfolioSummary(resolvedClientId);
                }

                // Priority 2: Search research documents (vector search)
                const researchResult = await this.wealthService.searchResearch({
                    query: queryStr,
                    topK: queryStr ? searchK : browseK,
                    category: undefined,
                    riskProfile: riskProfile || undefined
                });

                return {
                    ...researchResult,
                    portfolioInsight,
                    searchSource: portfolioInsight ? 'database' : 'research',
                    sourceNote: portfolioInsight
                        ? 'Answer sourced from portfolio database. Related research articles shown below for reference.'
                        : 'Results from investment research documents ranked by semantic similarity.'
                };
            }

            if (action === 'list_customers') {
                if (clientId) {
                    return await this.wealthService.searchCustomers({
                        exactClientId: clientId,
                        riskProfile: riskProfile || undefined,
                        currency: currency || undefined,
                        includeFacets
                    });
                }
                const hasFilters = !!(searchText || riskProfile || currency);
                if (!hasFilters) {
                    const customers = await this.wealthService.listCustomers();
                    return { customers };
                }
                return await this.wealthService.searchCustomers({
                    searchText: searchText || undefined,
                    autocompletePrefix: searchText || undefined,
                    riskProfile: riskProfile || undefined,
                    currency: currency || undefined,
                    includeFacets
                });
            }

            if (!clientId) {
                const actionLabel = rawAction.split('\u2014')[0]?.trim() || rawAction;
                return {
                    error: 'MISSING_CLIENT_ID',
                    message: `"${actionLabel}" requires a Client ID. Please enter one (e.g. client-IND-001) and try again.`,
                    seededClients: [...SEEDED_CLIENT_IDS]
                };
            }

            if (action === 'health_analysis') {
                const portfolio = await this.wealthService.getPortfolioWithRecommendations(clientId);
                if (!portfolio) {
                    return {
                        error: 'PORTFOLIO_NOT_FOUND',
                        message: `Client "${clientId}" not found.`,
                        seededClients: [...SEEDED_CLIENT_IDS]
                    };
                }
                const { governingRulesSummary, categoryBounds, maxSinglePositionPct, ...p } = portfolio;
                return {
                    clientId: p.clientId,
                    name: p.clientName,
                    healthScore: p.healthScore,
                    currency: p.currency,
                    totalValue: p.totalValue,
                    assets: p.assets,
                    lastRebalanceDate: p.lastRebalanceDate,
                    driftSummary: p.healthScore < parseInt(process.env.WEALTH_HEALTH_SCORE_THRESHOLD || '80') ? '⚠️ Off-balance' : '✅ Healthy',
                    governingRulesSummary,
                    categoryBounds: categoryBounds ?? {},
                    maxSinglePositionPct: maxSinglePositionPct ?? parseInt(process.env.WEALTH_DEFAULT_MAX_SINGLE_POSITION_PCT || '25')
                };
            }

            if (action === 'simulate_rebalance') {
                const proposal = await this.wealthService.analyzeDrift(clientId);
                if (!proposal) {
                    return { error: 'PORTFOLIO_NOT_FOUND', message: `Portfolio data unavailable for "${clientId}". Please verify the Client ID.`, seededClients: [...SEEDED_CLIENT_IDS] };
                }
                return { proposalId: `sim_${Date.now()}`, ...proposal };
            }

            if (action === 'execute_rebalance') {
                const proposal = await this.wealthService.analyzeDrift(clientId);
                if (!proposal || !proposal.trades?.length) {
                    return { error: 'NO_TRADES', message: 'No rebalance trades available. Run Simulate Rebalance first to generate a trade proposal.' };
                }
                const success = await this.wealthService.executeRebalance(clientId, proposal.trades);
                if (!success) {
                    return { error: 'EXECUTION_FAILED', message: `Trade execution failed for "${clientId}". Please retry or contact support.` };
                }
                emitEvent('trade.executed', { clientId, trades: proposal.trades, timestamp: new Date().toISOString() });
                return { status: 'executed', message: `Orders filled for ${clientId}.`, trades: proposal.trades };
            }

            return { error: 'INVALID_ACTION', message: `Unknown action: "${action}". Please select a valid action from the dropdown.` };
        } catch (e: any) {
            const stack = e instanceof Error ? e.stack : String(e);
            const msg = e.message || String(e);
            process.stderr.write(`[Wealth-Tool ERROR] action=${action} clientId=${clientId || 'none'} error=${msg}\n${stack}\n`);
            const lowerMsg = msg.toLowerCase();
            const isDbError = lowerMsg.includes('connect') || lowerMsg.includes('econnrefused') || lowerMsg.includes('topology')
                || lowerMsg.includes('mongodb') || lowerMsg.includes('database') || lowerMsg.includes('mongo');
            const userMessage = isDbError
                ? 'Database connection failed. Please ensure MongoDB is running (e.g. colima start && docker start mongodb) and data is seeded (npm run seed:portfolios).'
                : msg;
            return { error: isDbError ? 'DB_OFFLINE' : 'SYSTEM_ERROR', status: 'ERROR', message: userMessage };
        }
    }
}
