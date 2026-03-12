/**
 * Wealth Management — Data Interfaces
 *
 * TypeScript interfaces for the domain model: Asset, Portfolio, TradeProposal,
 * and InvestmentResearch. Used by the service layer, seed script, and widget.
 * Actual data lives in MongoDB; see seed-portfolios.ts for sample records.
 */

import { Document } from 'mongodb';

export interface Asset {
    symbol: string;
    name: string;
    category: 'equity' | 'fixed-income' | 'alternative' | 'cash';
    price: number;
    weight: number; // current percentage of portfolio
    targetWeight: number; // target percentage
}

export interface Portfolio extends Document {
    clientId: string;

    clientName: string;
    riskProfile: 'conservative' | 'balanced' | 'aggressive';
    totalValue: number;
    currency: string;
    assets: Asset[];
    lastRebalanceDate?: string;
    healthScore: number; // 0-100 indicating closeness to target
    netWorthMasked?: string;
}

export interface TradeProposal {
    portfolioId: string;
    trades: Array<{
        symbol: string;
        action: 'buy' | 'sell';
        quantity: number;
        estimatedValue?: number; // Made optional
        reason: string;
    }>;

    summary: {
        totalValueToMove: number;
        impactOnHealthScore: number;
    };
}

export interface InvestmentResearch {
    researchId: string;
    title: string;
    summary: string;
    content: string;
    category: 'market_outlook' | 'sector_analysis' | 'strategy' | 'risk_advisory';
    tags: string[];
    author: string;
    publishedDate: string;
    riskProfiles: Array<'conservative' | 'balanced' | 'aggressive'>;
    embedding: number[];
}

