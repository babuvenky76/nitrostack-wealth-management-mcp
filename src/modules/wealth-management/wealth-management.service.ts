/**
 * Wealth Management Service
 *
 * Business logic for portfolio operations: fetch by client, analyze allocation drift,
 * and simulate or execute rebalance trades. All data is read/written via DatabaseService
 * (MongoDB). Recommendations and rebalance suggestions follow governing rules from
 * the governing_rules collection (organizational policy for HNIs).
 */

import { Injectable } from '@nitrostack/core';
import type { Document } from 'mongodb';
import { Portfolio, TradeProposal, InvestmentResearch } from './wealth-management.data.js';
import { DatabaseService } from './database.service.js';
import type { GoverningRule, ResolvedRules, RiskProfile } from './wealth-management.rules.js';
import { resolveGoverningRules } from './wealth-management.rules.js';
import { generateEmbedding, cosineSimilarity } from './vector-embeddings.js';

const CUSTOMER_PROJECTION = { clientId: 1, clientName: 1, healthScore: 1, totalValue: 1, currency: 1, riskProfile: 1, lastRebalanceDate: 1, assets: 1, _id: 0 } as const;

function mapPortfolioRow(r: any): { clientId: string; clientName: string; healthScore: number; totalValue: number; currency: string; riskProfile: string; lastRebalanceDate?: string; assetCount: number; score?: number } {
    return {
        clientId: r.clientId,
        clientName: r.clientName,
        healthScore: r.healthScore ?? 0,
        totalValue: r.totalValue ?? 0,
        currency: r.currency ?? 'USD',
        riskProfile: r.riskProfile ?? 'balanced',
        lastRebalanceDate: r.lastRebalanceDate ?? undefined,
        assetCount: Array.isArray(r.assets) ? r.assets.length : 0,
        ...(r.score != null && { score: Math.round(r.score * 100) / 100 })
    };
}

@Injectable({ deps: [DatabaseService] })
export class WealthManagementService {
    private isConnected = false;

    constructor(private dbService: DatabaseService) { }

    private async ensureConnection() {
        try {
            await this.dbService.connect();
            this.isConnected = true;
        } catch (e) {
            this.isConnected = false;
            const msg = e instanceof Error ? e.message : String(e);
            process.stderr.write(`[WealthService] ensureConnection failed: ${msg}\n`);
            throw e;
        }
    }

    private async getCollection<T extends Document>(name: string) {
        await this.ensureConnection();
        return this.dbService.getCollection<T>(name);
    }

    /** Load active governing rules from DB and resolve for the given risk profile. */
    async getResolvedRules(riskProfile: RiskProfile): Promise<ResolvedRules> {
        const coll = await this.getCollection<GoverningRule>('governing_rules');
        const rules = await coll.find({ active: true }).toArray();
        return resolveGoverningRules(rules, riskProfile);
    }

    /** List all customers (portfolios) for dashboard display. */
    async listCustomers(): Promise<Array<{ clientId: string; clientName: string; healthScore: number; totalValue: number; currency: string; riskProfile: string; lastRebalanceDate?: string; assetCount: number }>> {
        try {
            const collection = await this.getCollection<Portfolio>('portfolios');
            const list = await collection.find({}, { projection: CUSTOMER_PROJECTION }).toArray();
            return list.map(mapPortfolioRow);
        } catch (e: any) {
            process.stderr.write(`[WealthService] listCustomers failed: ${e.message}\n${e.stack || ''}\n`);
            throw new Error('Failed to retrieve customer list. Please verify MongoDB is running.');
        }
    }

    /**
     * Load search synonyms from search_synonyms collection for query expansion.
     */
    private async loadSynonyms(): Promise<Map<string, string[]>> {
        const coll = await this.getCollection<{ mapping: string; terms: string[] }>('search_synonyms');
        const docs = await coll.find({}).toArray();
        const map = new Map<string, string[]>();
        for (const d of docs) {
            if (d.mapping && Array.isArray(d.terms)) map.set(String(d.mapping).toLowerCase().trim(), d.terms);
        }
        return map;
    }

    /**
     * MongoDB full-text search with automatic regex fallback for partial/misspelt words.
     *
     * Strategy:
     *  1. Try $text (full-word, relevance-scored, synonym-expanded).
     *  2. If $text yields 0 results → retry with case-insensitive $regex (contains)
     *     so partial input like "Rahu" still matches "Rahul Bharti".
     *  3. Faceted search (riskProfile, currency counts) always uses the same filter.
     */
    async searchCustomers(options: {
        searchText?: string;
        autocompletePrefix?: string;
        exactClientId?: string;
        riskProfile?: string;
        currency?: string;
        includeFacets?: boolean;
        limit?: number;
    }): Promise<{
        customers: Array<{ clientId: string; clientName: string; healthScore: number; totalValue: number; currency: string; riskProfile: string; lastRebalanceDate?: string; assetCount: number; score?: number; highlights?: string[] }>;
        facets?: { riskProfile: Array<{ value: string; count: number }>; currency: Array<{ value: string; count: number }> };
        searchTerms: string[];
    }> {
      try {
        const collection = await this.getCollection<Portfolio>('portfolios');
        const defaultLimit = parseInt(process.env.WEALTH_SEARCH_CUSTOMER_LIMIT || '50');
        const { searchText, autocompletePrefix, exactClientId, riskProfile, currency, includeFacets = true, limit = defaultLimit } = options;

        const rawInput = (searchText || '').trim();
        const searchTerms: string[] = [];
        let expandedQuery = '';
        if (rawInput) {
            const tokens = rawInput.split(/\s+/).filter(Boolean);
            const synonyms = await this.loadSynonyms();
            const expanded = new Set<string>();
            for (const t of tokens) {
                expanded.add(t);
                searchTerms.push(t);
                const syns = synonyms.get(t.toLowerCase());
                if (syns) for (const s of syns) expanded.add(s);
            }
            expandedQuery = [...expanded].join(' ');
        }

        const filterMatch: any = {};
        if (riskProfile) filterMatch.riskProfile = riskProfile;
        if (currency) filterMatch.currency = currency;

        const projection = CUSTOMER_PROJECTION;

        const buildFacets = async (match: any) => {
            const [f] = await collection.aggregate([{
                $facet: {
                    byRiskProfile: [{ $match: match }, { $group: { _id: '$riskProfile', count: { $sum: 1 } } }, { $sort: { count: -1 } }],
                    byCurrency: [{ $match: match }, { $group: { _id: '$currency', count: { $sum: 1 } } }, { $sort: { count: -1 } }]
                }
            }]).toArray();
            return {
                riskProfile: (f?.byRiskProfile || []).map((r: any) => ({ value: r._id || '', count: r.count })),
                currency: (f?.byCurrency || []).map((r: any) => ({ value: r._id || '', count: r.count }))
            };
        };

        /** $text search pipeline */
        const tryTextSearch = async (): Promise<any[]> => {
            if (!expandedQuery) return [];
            const match = { ...filterMatch, $text: { $search: expandedQuery } };
            return collection.aggregate([
                { $match: match },
                { $addFields: { score: { $meta: 'textScore' } } },
                { $project: { clientId: 1, clientName: 1, healthScore: 1, totalValue: 1, currency: 1, riskProfile: 1, lastRebalanceDate: 1, assets: 1, _id: 0, score: 1 } },
                { $sort: { score: -1 } },
                { $limit: limit }
            ]).toArray();
        };

        /** Case-insensitive regex fallback (partial/prefix matching on clientName + clientId) */
        const tryRegexSearch = async (): Promise<any[]> => {
            const escaped = rawInput.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regexMatch: any = {
                ...filterMatch,
                $or: [
                    { clientName: { $regex: escaped, $options: 'i' } },
                    { clientId: { $regex: escaped, $options: 'i' } }
                ]
            };
            return collection.find(regexMatch, { projection }).limit(limit).toArray();
        };

        /** Autocomplete prefix ($regex ^prefix on name/id) */
        const tryPrefixSearch = async (): Promise<any[]> => {
            if (!autocompletePrefix?.trim()) return [];
            const prefix = autocompletePrefix.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const match: any = {
                ...filterMatch,
                $or: [
                    { clientName: { $regex: `^${prefix}`, $options: 'i' } },
                    { clientId: { $regex: `^${prefix}`, $options: 'i' } }
                ]
            };
            return collection.find(match, { projection }).limit(limit).toArray();
        };

        let results: any[] = [];

        if (exactClientId) {
            const exactMatch = { ...filterMatch, clientId: exactClientId };
            results = await collection.find(exactMatch, { projection }).limit(limit).toArray();
            if (results.length === 0) {
                const escaped = exactClientId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regexMatch = { ...filterMatch, clientId: { $regex: escaped, $options: 'i' } };
                results = await collection.find(regexMatch, { projection }).limit(limit).toArray();
            }
            searchTerms.push(exactClientId);
        } else if (expandedQuery) {
            results = await tryTextSearch();
            if (results.length === 0) results = await tryRegexSearch();
        } else if (autocompletePrefix?.trim()) {
            results = await tryPrefixSearch();
        } else {
            results = await collection.find(filterMatch, { projection }).limit(limit).toArray();
        }

        const customers = results.map(mapPortfolioRow);
        const facets = includeFacets ? await buildFacets(Object.keys(filterMatch).length ? filterMatch : {}) : undefined;
        return { customers, facets, searchTerms };
      } catch (e: any) {
        process.stderr.write(`[WealthService] searchCustomers failed: searchText="${options.searchText}" riskProfile="${options.riskProfile}" currency="${options.currency}" error=${e.message}\n${e.stack || ''}\n`);
        throw new Error('Customer search failed. Please verify MongoDB is running and data is seeded.');
      }
    }

    async getPortfolioByClient(clientId: string): Promise<Portfolio | null> {
        try {
            const collection = await this.getCollection<Portfolio>('portfolios');
            const portfolio = await collection.findOne({ clientId });
            if (portfolio) {
                const { _id, ...cleanData } = portfolio as any;
                return cleanData as Portfolio;
            }
            return null;
        } catch (e: any) {
            process.stderr.write(`[WealthService] getPortfolioByClient failed for clientId="${clientId}": ${e.message}\n${e.stack || ''}\n`);
            throw new Error(`Database fetch failed for client "${clientId}". Please verify MongoDB is running.`);
        }
    }

    /**
     * Returns portfolio with assets enriched with recommendationReason based on governing rules.
     */
    async getPortfolioWithRecommendations(clientId: string): Promise<(Portfolio & {
        assets: Array<Portfolio['assets'][0] & { recommendationReason: string }>;
        governingRulesSummary?: string;
        categoryBounds?: Record<string, { min: number; max: number }>;
        maxSinglePositionPct?: number;
    }) | null> {
      try {
        const portfolio = await this.getPortfolioByClient(clientId);
        if (!portfolio) return null;

        const rules = await this.getResolvedRules(portfolio.riskProfile as RiskProfile);
        const bounds = rules.categoryBounds;
        const threshold = rules.rebalanceThresholdPct;
        const maxSingle = rules.maxSinglePositionPct;

        const governingRulesSummary = `Governed by: rebalance threshold ${threshold}%, max single position ${maxSingle}%, category bounds (e.g. equity ${bounds.equity?.min ?? '—'}-${bounds.equity?.max ?? '—'}% for ${portfolio.riskProfile}).`;

        const categoryBoundsForClient: Record<string, { min: number; max: number }> = {};
        for (const [k, v] of Object.entries(bounds)) {
            if (v && typeof v.min === 'number' && typeof v.max === 'number') categoryBoundsForClient[k] = v;
        }

        const assetsWithReasons = portfolio.assets.map((a) => {
            const drift = a.weight - a.targetWeight;
            const absDrift = Math.abs(drift);
            const categoryBound = bounds[a.category];
            const ruleRef = categoryBound ? ` Per policy, ${a.category} is held within ${categoryBound.min}-${categoryBound.max}% for ${portfolio.riskProfile} clients.` : '';

            let recommendationReason: string;
            if (absDrift < 1) {
                recommendationReason = `Already aligned with target (${a.targetWeight}%). No change needed for ${a.symbol}.`;
            } else if (absDrift < threshold) {
                recommendationReason = `Drift ${absDrift.toFixed(1)}% is below the organization's rebalance threshold (${threshold}%). No trade recommended; optional to adjust when convenient.${ruleRef}`;
            } else if (a.weight > maxSingle) {
                recommendationReason = `Current allocation (${a.weight}%) exceeds concentration cap (${maxSingle}%). Per policy, reducing toward ${Math.min(a.targetWeight, maxSingle)}% lowers single-name risk.${ruleRef}`;
            } else if (drift > 0) {
                recommendationReason = `Current allocation (${a.weight}%) is above target (${a.targetWeight}%). Reducing to ${a.targetWeight}% aligns with rebalance threshold (${threshold}%) and your ${portfolio.riskProfile} profile.${ruleRef}`;
            } else {
                recommendationReason = `Current allocation (${a.weight}%) is below target (${a.targetWeight}%). Increasing to ${a.targetWeight}% improves diversification within policy bounds.${ruleRef}`;
            }

            return { ...a, recommendationReason };
        });

        return {
            ...portfolio,
            assets: assetsWithReasons,
            governingRulesSummary,
            categoryBounds: categoryBoundsForClient,
            maxSinglePositionPct: maxSingle
        };
      } catch (e: any) {
        process.stderr.write(`[WealthService] getPortfolioWithRecommendations failed for clientId="${clientId}": ${e.message}\n${e.stack || ''}\n`);
        throw new Error(`Portfolio analysis failed for client "${clientId}". Please verify MongoDB is running.`);
      }
    }

    /**
     * Analyze drift and propose rebalance trades subject to governing rules.
     */
    async analyzeDrift(clientId: string): Promise<TradeProposal | null> {
      try {
        const portfolio = await this.getPortfolioByClient(clientId);
        if (!portfolio) return null;

        const rules = await this.getResolvedRules(portfolio.riskProfile as RiskProfile);
        const { rebalanceThresholdPct, minTradePct, maxSinglePositionPct } = rules;

        const trades: TradeProposal['trades'] = [];
        let totalImpact = 0;

        for (const asset of portfolio.assets) {
            let targetWeight = asset.targetWeight;
            if (targetWeight > maxSinglePositionPct) targetWeight = maxSinglePositionPct;

            const drift = targetWeight - asset.weight;
            const absDrift = Math.abs(drift);
            if (absDrift < rebalanceThresholdPct) continue;
            if (absDrift < minTradePct) continue;

            const quantity = Math.abs(Math.floor(portfolio.totalValue * (drift / 100) / asset.price));
            if (quantity <= 0) continue;

            const action = drift > 0 ? 'buy' : 'sell';
            const ruleReason = `Drift ${absDrift.toFixed(0)}% exceeds rebalance threshold (${rebalanceThresholdPct}%).`;

            trades.push({ symbol: asset.symbol, action, quantity, reason: ruleReason });
            totalImpact += absDrift;
        }

        return {
            portfolioId: clientId,
            trades,
            summary: {
                totalValueToMove: Math.round(portfolio.totalValue * (totalImpact / 100)),
                impactOnHealthScore: Math.min(100 - portfolio.healthScore, Math.round(totalImpact))
            }
        };
      } catch (e: any) {
        process.stderr.write(`[WealthService] analyzeDrift failed for clientId="${clientId}": ${e.message}\n${e.stack || ''}\n`);
        throw new Error(`Drift analysis failed for client "${clientId}". Please verify MongoDB is running.`);
      }
    }

    async executeRebalance(clientId: string, trades: any[]): Promise<boolean> {
        const delayMs = parseInt(process.env.WEALTH_EXECUTE_SIMULATED_DELAY_MS || '800');
        await new Promise(resolve => setTimeout(resolve, delayMs));
        return true;
    }

    /**
     * Find a clientId by matching client name against the query string.
     * Performs a case-insensitive match of any stored clientName within the query.
     */
    async findClientIdByQuery(query: string): Promise<string | null> {
      try {
        const collection = await this.getCollection<Portfolio>('portfolios');
        const clients = await collection.find({}, { projection: { clientId: 1, clientName: 1, _id: 0 } }).toArray();
        const lower = query.toLowerCase();
        for (const c of clients) {
            if (c.clientName && lower.includes(c.clientName.toLowerCase())) {
                return c.clientId;
            }
        }
        const tokens = lower.split(/\s+/).filter(t => t.length > 2);
        for (const c of clients) {
            const nameParts = (c.clientName || '').toLowerCase().split(/\s+/);
            if (nameParts.some(part => part.length > 2 && tokens.includes(part))) {
                return c.clientId;
            }
        }
        return null;
      } catch (e: any) {
        process.stderr.write(`[WealthService] findClientIdByQuery failed: ${e.message}\n`);
        return null;
      }
    }

    /**
     * Generate a plain-English summary of a client's portfolio.
     * Returns null if the client is not found.
     */
    async generatePortfolioSummary(clientId: string): Promise<string | null> {
      try {
        const portfolio = await this.getPortfolioByClient(clientId);
        if (!portfolio) return null;

        const totalFormatted = portfolio.totalValue.toLocaleString('en-US', { style: 'currency', currency: portfolio.currency, maximumFractionDigits: 0 });
        const healthyThreshold = parseInt(process.env.WEALTH_HEALTH_SCORE_THRESHOLD || '80');
        const moderateThreshold = parseInt(process.env.WEALTH_HEALTH_MODERATE_THRESHOLD || '60');
        const healthLabel = portfolio.healthScore >= healthyThreshold ? 'healthy' : portfolio.healthScore >= moderateThreshold ? 'moderate' : 'needs attention';

        const assetLines = portfolio.assets.map(a => {
            const value = (portfolio.totalValue * a.weight / 100);
            const valStr = value.toLocaleString('en-US', { style: 'currency', currency: portfolio.currency, maximumFractionDigits: 0 });
            const drift = Math.abs(a.weight - a.targetWeight);
            const driftNote = drift < 1 ? 'on target' : drift < 5 ? 'slightly off target' : 'significantly off target';
            return `  • ${a.name} (${a.symbol}) — ${a.category} — ${a.weight}% of portfolio (${valStr}), target ${a.targetWeight}%, ${driftNote}`;
        });

        const categoryMap: Record<string, number> = {};
        for (const a of portfolio.assets) {
            categoryMap[a.category] = (categoryMap[a.category] || 0) + a.weight;
        }
        const categoryLines = Object.entries(categoryMap)
            .sort((a, b) => b[1] - a[1])
            .map(([cat, pct]) => `${cat}: ${pct.toFixed(1)}%`).join(', ');

        return [
            `${portfolio.clientName} (${portfolio.clientId}) has a ${portfolio.riskProfile} risk profile portfolio valued at ${totalFormatted} (${portfolio.currency}).`,
            ``,
            `Portfolio health score is ${portfolio.healthScore}/100 (${healthLabel}).`,
            portfolio.lastRebalanceDate ? `Last rebalanced on ${new Date(portfolio.lastRebalanceDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}.` : '',
            ``,
            `Asset allocation by category: ${categoryLines}.`,
            ``,
            `Holdings (${portfolio.assets.length} assets):`,
            ...assetLines
        ].filter(Boolean).join('\n');
      } catch (e: any) {
        process.stderr.write(`[WealthService] generatePortfolioSummary failed for "${clientId}": ${e.message}\n${e.stack || ''}\n`);
        return null;
      }
    }

    /**
     * Semantic search over investment research using MongoDB-stored vector embeddings.
     *
     * Flow:
     *  1. Generate a query embedding using the same vocabulary-based model.
     *  2. Fetch all research documents (with embeddings) from MongoDB.
     *  3. Compute cosine similarity between query vector and each document vector.
     *  4. Sort by similarity and return top-K results.
     *
     * For MongoDB Atlas: replace steps 2-4 with the $vectorSearch aggregation stage:
     *   collection.aggregate([{ $vectorSearch: { index: "vector_index", path: "embedding",
     *     queryVector: queryEmbedding, numCandidates: 50, limit: topK } }])
     */
    async searchResearch(options: {
        query: string;
        topK?: number;
        category?: string;
        riskProfile?: string;
    }): Promise<{
        researchResults: Array<{
            researchId: string;
            title: string;
            summary: string;
            content: string;
            category: string;
            tags: string[];
            author: string;
            publishedDate: string;
            riskProfiles: string[];
            similarity: number;
        }>;
        query: string;
        embeddingDim: number;
        totalDocsScanned: number;
        searchMethod: string;
    }> {
      try {
        const defaultTopK = parseInt(process.env.WEALTH_RESEARCH_TOP_K || '8');
        const { query, topK = defaultTopK, category, riskProfile } = options;
        const collection = await this.getCollection<InvestmentResearch>('investment_research');

        const queryEmbedding = generateEmbedding(query);

        const filter: any = {};
        if (category) filter.category = category;
        if (riskProfile) filter.riskProfiles = riskProfile;

        const docs = await collection.find(filter).toArray();

        const scored = docs
            .map(doc => {
                const sim = cosineSimilarity(queryEmbedding, doc.embedding || []);
                return {
                    researchId: doc.researchId,
                    title: doc.title,
                    summary: doc.summary,
                    content: doc.content,
                    category: doc.category,
                    tags: doc.tags,
                    author: doc.author,
                    publishedDate: doc.publishedDate,
                    riskProfiles: doc.riskProfiles,
                    similarity: Math.round(sim * 10000) / 10000
                };
            })
            .filter(d => d.similarity > parseFloat(process.env.WEALTH_VECTOR_SIMILARITY_THRESHOLD || '0.01'))
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, topK);

        return {
            researchResults: scored,
            query,
            embeddingDim: queryEmbedding.length,
            totalDocsScanned: docs.length,
            searchMethod: 'cosine_similarity (local embeddings)'
        };
      } catch (e: any) {
        process.stderr.write(`[WealthService] searchResearch failed: query="${options.query}" error=${e.message}\n${e.stack || ''}\n`);
        throw new Error('Research search failed. Please verify MongoDB is running and research data is seeded.');
      }
    }
}
