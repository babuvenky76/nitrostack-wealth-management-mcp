/**
 * Wealth Management — Database Seed Script
 *
 * Populates MongoDB with synthetic demo data for the wealth management module.
 * ALL names, values, and identifiers in this file are fictional and generated
 * solely for demonstration purposes. No real customer data is used.
 *
 * Collections seeded:
 *   1. portfolios          — Sample client portfolios with assets & allocations
 *   2. governing_rules     — Organizational policy rules for HNI recommendations
 *   3. search_synonyms     — Full-text search synonym mappings
 *   4. investment_research  — Research documents with vector embeddings
 *
 * MongoDB URI resolution:
 *   MONGODB_ATLAS_URI (full SRV) takes priority; falls back to MONGODB_URI.
 *
 * Run: npm run seed:portfolios
 */

import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { MongoClient } from 'mongodb';
import { generateEmbedding, EMBEDDING_DIM } from './vector-embeddings.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '..', '..', '..', '.env') });

import { getMongoUri } from '../../common/utils/mongo-uri.js';

/** JSON schema for wealth_management portfolios collection (MongoDB schema validation) */
const PORTFOLIO_VALIDATOR = {
    $jsonSchema: {
        bsonType: 'object',
        required: ['clientId', 'clientName', 'riskProfile', 'totalValue', 'currency', 'assets'],
        properties: {
            clientId: { bsonType: 'string', description: 'Unique client identifier' },
            clientName: { bsonType: 'string', description: 'Display name' },
            riskProfile: { enum: ['conservative', 'balanced', 'aggressive'], description: 'Risk profile' },
            totalValue: { bsonType: 'number', minimum: 0, description: 'Portfolio value' },
            currency: { bsonType: 'string', description: 'e.g. USD, INR' },
            healthScore: { bsonType: 'number', minimum: 0, maximum: 100, description: '0-100' },
            assets: {
                bsonType: 'array',
                items: {
                    bsonType: 'object',
                    required: ['symbol', 'name', 'category', 'price', 'weight', 'targetWeight'],
                    properties: {
                        symbol: { bsonType: 'string' },
                        name: { bsonType: 'string' },
                        category: { enum: ['equity', 'fixed-income', 'alternative', 'cash'] },
                        price: { bsonType: 'number', minimum: 0 },
                        weight: { bsonType: 'number', minimum: 0, maximum: 100 },
                        targetWeight: { bsonType: 'number', minimum: 0, maximum: 100 }
                    }
                }
            },
            lastRebalanceDate: { bsonType: 'string' }
        }
    }
};

async function seed() {
    const uri = getMongoUri();
    const isAtlas = uri.includes('mongodb+srv://');
    const client = new MongoClient(uri, {
        serverSelectionTimeoutMS: parseInt(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || '10000'),
        connectTimeoutMS: parseInt(process.env.MONGODB_CONNECT_TIMEOUT_MS || '10000'),
        ...(isAtlas ? {} : { directConnection: true })
    });

    try {
        await client.connect();
        const db = client.db();

        // Create or replace portfolios collection with schema (wealth_management only)
        const collections = await db.listCollections({ name: 'portfolios' }).toArray();
        if (collections.length > 0) {
            await db.dropCollection('portfolios');
        }
        await db.createCollection('portfolios', { validator: PORTFOLIO_VALIDATOR });

        const portfolioCollection = db.collection('portfolios');

        const bhartiPortfolio = {
            clientId: 'client-IND-001',
            clientName: 'Rahul Bharti',
            riskProfile: 'aggressive',
            totalValue: 15500000.00,
            currency: 'INR',
            healthScore: 72,
            assets: [
                { symbol: 'RELIANCE.NS', name: 'Reliance Industries', category: 'equity', price: 1441.30, weight: 65, targetWeight: 40 },
                { symbol: 'TCS.NS', name: 'TCS', category: 'equity', price: 2637.40, weight: 15, targetWeight: 30 },
                { symbol: 'BANKNIFTY', name: 'Nifty Bank Index Fund', category: 'equity', price: 59839.65, weight: 15, targetWeight: 20 },
                { symbol: 'CASH', name: 'Cash Reserves', category: 'cash', price: 1.00, weight: 5, targetWeight: 10 }
            ],
            lastRebalanceDate: new Date().toISOString()
        };

        const globalPortfolio = {
            clientId: 'client-US-001',
            clientName: 'Sophia Reynolds',
            riskProfile: 'balanced',
            totalValue: 2450000.00,
            currency: 'USD',
            healthScore: 45,
            assets: [
                { symbol: 'AAPL', name: 'Apple Inc.', category: 'equity', price: 264.72, weight: 45, targetWeight: 25 },
                { symbol: 'MSFT', name: 'Microsoft Corp.', category: 'equity', price: 398.55, weight: 35, targetWeight: 25 },
                { symbol: 'VTI', name: 'Vanguard Total Stock Market', category: 'equity', price: 338.31, weight: 5, targetWeight: 25 },
                { symbol: 'BND', name: 'Vanguard Total Bond Market', category: 'fixed-income', price: 75.17, weight: 10, targetWeight: 20 },
                { symbol: 'CASH', name: 'Cash Reserves', category: 'cash', price: 1.00, weight: 5, targetWeight: 5 }
            ],
            lastRebalanceDate: new Date().toISOString()
        };

        const techPortfolio = {
            clientId: 'client-TECH-001',
            clientName: 'Nitin Kumar',
            riskProfile: 'aggressive',
            totalValue: 8500000.00,
            currency: 'INR',
            healthScore: 88,
            assets: [
                { symbol: 'NIFTY50', name: 'Nifty 50 Index', category: 'equity', price: 24865.70, weight: 60, targetWeight: 60 },
                { symbol: 'QQQ', name: 'Invesco QQQ (Nasdaq 100)', category: 'equity', price: 608.09, weight: 30, targetWeight: 30 },
                { symbol: 'CASH', name: 'Cash Reserves', category: 'cash', price: 1.00, weight: 10, targetWeight: 10 }
            ],
            lastRebalanceDate: new Date().toISOString()
        };

        await portfolioCollection.insertMany([bhartiPortfolio, globalPortfolio, techPortfolio]);
        console.log('✅ Wealth Management: portfolios collection created with schema and 3 documents seeded.');
        console.log('   Clients: client-IND-001, client-US-001, client-TECH-001');

        // ─── Full-text search: text index on clientName + clientId (MongoDB $text, relevance scoring) ───
        try {
            await portfolioCollection.dropIndex('clientName_text_clientId_text');
        } catch (indexErr: any) {
            if (indexErr?.codeName !== 'IndexNotFound') {
                console.warn('[Seed] Could not drop text index (may not exist):', indexErr.message);
            }
        }
        await portfolioCollection.createIndex(
            { clientName: 'text', clientId: 'text' },
            { name: 'clientName_text_clientId_text', default_language: 'english' }
        );
        console.log('✅ Text index created on portfolios (clientName, clientId) for full-text search.');

        // ─── Search synonyms (synonym support for search expansion) ───
        const searchSynonymsCollection = db.collection('search_synonyms');
        await searchSynonymsCollection.deleteMany({});
        const synonymDocs = [
            { mapping: 'agg', terms: ['aggressive'] },
            { mapping: 'aggressive', terms: ['agg'] },
            { mapping: 'bal', terms: ['balanced'] },
            { mapping: 'balanced', terms: ['bal'] },
            { mapping: 'cons', terms: ['conservative'] },
            { mapping: 'conservative', terms: ['cons'] },
            { mapping: 'tech', terms: ['technology', 'TECH'] },
            { mapping: 'india', terms: ['IND', 'Indian'] },
            { mapping: 'us', terms: ['US', 'USA'] },
            { mapping: 'reynolds', terms: ['Reynolds'] },
            { mapping: 'bharti', terms: ['Bharti'] },
            { mapping: 'kumar', terms: ['Kumar'] }
        ];
        await searchSynonymsCollection.insertMany(synonymDocs);
        console.log('✅ Search synonyms seeded (' + synonymDocs.length + ' mappings).');

        // ─── Governing rules (organizational policy for HNI recommendations) ───
        const governingRulesCollection = db.collection('governing_rules');
        await governingRulesCollection.deleteMany({});

        const governingRules = [
            { ruleId: 'REBAL_THRESHOLD_PCT', name: 'Rebalance threshold', description: 'Only recommend rebalancing when drift from target exceeds this % (avoids churn).', ruleType: 'rebalance_threshold_pct', riskProfiles: [], value: 5, active: true },
            { ruleId: 'MIN_TRADE_PCT', name: 'Minimum trade size', description: 'Do not suggest trades that move less than this % of portfolio value.', ruleType: 'min_trade_pct', riskProfiles: [], value: 1, active: true },
            { ruleId: 'MAX_SINGLE_POSITION_PCT', name: 'Single-position concentration cap', description: 'No single position may exceed this % of portfolio (concentration risk).', ruleType: 'max_single_position_pct', riskProfiles: [], value: 25, active: true },
            { ruleId: 'EQ_MIN_CONS', name: 'Equity floor (conservative)', description: 'Minimum equity allocation for conservative HNIs.', ruleType: 'asset_class_min', riskProfiles: ['conservative'], category: 'equity', value: 20, active: true },
            { ruleId: 'EQ_MAX_CONS', name: 'Equity cap (conservative)', description: 'Maximum equity allocation for conservative HNIs.', ruleType: 'asset_class_max', riskProfiles: ['conservative'], category: 'equity', value: 40, active: true },
            { ruleId: 'EQ_MIN_BAL', name: 'Equity floor (balanced)', description: 'Minimum equity allocation for balanced HNIs.', ruleType: 'asset_class_min', riskProfiles: ['balanced'], category: 'equity', value: 40, active: true },
            { ruleId: 'EQ_MAX_BAL', name: 'Equity cap (balanced)', description: 'Maximum equity allocation for balanced HNIs.', ruleType: 'asset_class_max', riskProfiles: ['balanced'], category: 'equity', value: 60, active: true },
            { ruleId: 'EQ_MIN_AGG', name: 'Equity floor (aggressive)', description: 'Minimum equity allocation for aggressive HNIs.', ruleType: 'asset_class_min', riskProfiles: ['aggressive'], category: 'equity', value: 60, active: true },
            { ruleId: 'EQ_MAX_AGG', name: 'Equity cap (aggressive)', description: 'Maximum equity allocation for aggressive HNIs.', ruleType: 'asset_class_max', riskProfiles: ['aggressive'], category: 'equity', value: 85, active: true },
            { ruleId: 'CASH_MIN', name: 'Cash floor', description: 'Minimum cash/liquidity allocation across all profiles.', ruleType: 'asset_class_min', riskProfiles: [], category: 'cash', value: 5, active: true },
            { ruleId: 'CASH_MAX', name: 'Cash cap', description: 'Maximum cash allocation to keep capital deployed.', ruleType: 'asset_class_max', riskProfiles: [], category: 'cash', value: 15, active: true },
        ];

        await governingRulesCollection.insertMany(governingRules);
        console.log('✅ Governing rules seeded (' + governingRules.length + ' rules). Recommendations will follow these policies.');

        // ─── Investment Research with Vector Embeddings (MongoDB Vector Search demo) ───
        const researchCollections = await db.listCollections({ name: 'investment_research' }).toArray();
        if (researchCollections.length > 0) await db.dropCollection('investment_research');

        await db.createCollection('investment_research', {
            validator: {
                $jsonSchema: {
                    bsonType: 'object',
                    required: ['researchId', 'title', 'summary', 'content', 'category', 'tags', 'author', 'publishedDate', 'embedding'],
                    properties: {
                        researchId: { bsonType: 'string' },
                        title: { bsonType: 'string' },
                        summary: { bsonType: 'string' },
                        content: { bsonType: 'string' },
                        category: { enum: ['market_outlook', 'sector_analysis', 'strategy', 'risk_advisory'] },
                        tags: { bsonType: 'array', items: { bsonType: 'string' } },
                        author: { bsonType: 'string' },
                        publishedDate: { bsonType: 'string' },
                        riskProfiles: { bsonType: 'array', items: { enum: ['conservative', 'balanced', 'aggressive'] } },
                        embedding: { bsonType: 'array', description: `${EMBEDDING_DIM}-dim vector embedding for semantic search` }
                    }
                }
            }
        });

        const researchDocs = [
            {
                researchId: 'RES-001',
                title: 'Navigating Inflation: Fixed Income Strategies for 2026',
                summary: 'A comprehensive guide to protecting portfolios against persistent inflation through Treasury Inflation-Protected Securities (TIPS), short-duration bonds, and commodity-linked instruments.',
                content: 'Inflation remains above central bank targets globally. For HNI portfolios, we recommend a barbell approach: allocate 15-20% to TIPS and inflation-linked bonds for direct CPI protection, while maintaining 10% in short-duration corporate bonds to reduce interest rate sensitivity. Gold and commodity ETFs (5-8%) provide additional inflation hedging. Conservative clients should emphasize TIPS, while aggressive profiles can add commodity futures for higher upside. Key risk: deflation reversal would underperform nominal bonds. Monitor Fed rate decisions and CPI prints monthly.',
                category: 'strategy' as const,
                tags: ['inflation', 'bonds', 'fixed-income', 'TIPS', 'gold', 'commodities', 'interest rates'],
                author: 'Dr. Meera Krishnan',
                publishedDate: '2026-02-15',
                riskProfiles: ['conservative' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-002',
                title: 'AI Revolution: Technology Sector Deep Dive 2026',
                summary: 'Analysis of the artificial intelligence investment landscape — from semiconductor leaders to enterprise SaaS platforms leveraging generative AI for productivity gains.',
                content: 'The AI technology revolution continues to reshape equity markets. Nvidia, TSMC, and Broadcom dominate the semiconductor layer with 60%+ GPU market share. Enterprise software companies (Microsoft, Salesforce, ServiceNow) are embedding AI copilots, driving 25-40% subscription revenue growth. We recommend a diversified tech allocation: 40% semis, 35% enterprise SaaS, 25% emerging AI-native startups via VC funds. Risks include regulatory crackdowns, energy costs for data centers, and valuation compression. Technology stocks are suitable for aggressive and balanced profiles with 5+ year horizons. The Nasdaq composite could reach 22,000 by year-end on strong AI capex spending.',
                category: 'sector_analysis' as const,
                tags: ['technology', 'AI', 'artificial intelligence', 'software', 'equity', 'growth', 'Nasdaq'],
                author: 'Rajiv Anand',
                publishedDate: '2026-03-01',
                riskProfiles: ['aggressive' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-003',
                title: "India's Growth Story: Emerging Market Powerhouse",
                summary: "India's GDP growth, demographic dividend, and infrastructure buildout make it the standout emerging market for 2026-2030. Sector picks across Nifty 50, mid-caps, and thematic funds.",
                content: "India's economy is projected to grow 7.2% in FY2026, making it the fastest-growing major economy. The demographic dividend (median age 28), digital infrastructure (UPI, Aadhaar), and government capex (₹11.1 lakh crore) drive our overweight call. We recommend: 30% Nifty 50 large-caps (HDFC Bank, Reliance, Infosys), 25% mid-cap growth (Dixon Tech, Persistent Systems), 20% infrastructure plays (L&T, Adani Ports), 15% financial services, 10% consumption themes. Key risks: monsoon dependency, INR volatility, and geopolitical tension with China. Indian equities suit aggressive investors; balanced profiles should limit to 15-20% of total equity allocation via diversified India ETFs.",
                category: 'market_outlook' as const,
                tags: ['India', 'emerging market', 'Nifty', 'growth', 'equity', 'infrastructure', 'Sensex'],
                author: 'Priya Sharma',
                publishedDate: '2026-01-20',
                riskProfiles: ['aggressive' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-004',
                title: 'Fixed Income in a Rising Rate Environment',
                summary: 'Strategies for bond portfolios when central banks maintain higher-for-longer interest rate policies. Duration management, credit quality, and floating-rate instruments.',
                content: 'With the Federal Reserve holding rates at 4.75-5.00% and the RBI at 6.50%, fixed income investors face duration risk. Our recommendations: 1) Shorten portfolio duration to 2-4 years to reduce rate sensitivity. 2) Favor floating-rate notes and bank loans that benefit from higher rates. 3) Investment-grade corporate bonds offer 150-200bps spread over treasuries with manageable default risk. 4) Avoid long-duration government bonds until rate cuts begin. For conservative HNIs, a laddered bond portfolio with maturities spanning 1-5 years provides predictable income. Target yield: 5.5-6.5% for USD portfolios, 7.5-8.5% for INR portfolios.',
                category: 'strategy' as const,
                tags: ['bonds', 'fixed-income', 'interest rates', 'Fed', 'conservative', 'yield', 'debt'],
                author: 'Marcus Chen',
                publishedDate: '2026-02-28',
                riskProfiles: ['conservative' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-005',
                title: 'ESG Investing: Performance Meets Purpose in 2026',
                summary: 'Environmental, Social, and Governance (ESG) funds have matured beyond exclusion screening. Analysis of alpha generation through sustainability integration.',
                content: 'ESG investing has evolved from simple negative screening to sophisticated factor integration. Top ESG ETFs (iShares ESG Aware, Vanguard ESG) have matched or outperformed benchmarks over 5 years. Climate-transition funds targeting renewable energy, electric vehicles, and carbon capture offer growth potential. Social factors — workforce diversity, supply chain ethics — correlate with lower operational risk. Governance quality remains the strongest alpha predictor. We recommend 10-20% ESG allocation across all risk profiles. Green bonds provide fixed-income ESG exposure with competitive yields. Key risk: greenwashing and inconsistent ESG ratings across providers.',
                category: 'strategy' as const,
                tags: ['ESG', 'sustainable', 'green', 'ethical', 'climate', 'renewable energy', 'impact investing'],
                author: 'Ananya Desai',
                publishedDate: '2026-01-10',
                riskProfiles: ['conservative' as const, 'balanced' as const, 'aggressive' as const]
            },
            {
                researchId: 'RES-006',
                title: 'Cryptocurrency Allocation: A Risk Framework for HNIs',
                summary: 'Institutional-grade framework for crypto allocation. Bitcoin as digital gold, Ethereum for DeFi yield, and risk budgeting for digital assets.',
                content: 'Bitcoin has established itself as a macro hedge asset, with spot ETF inflows exceeding $50B in 2025. For HNI portfolios, we recommend a tiered approach: Bitcoin (2-5% allocation) as digital gold / store of value; Ethereum (1-2%) for exposure to DeFi and smart contract ecosystems; zero allocation to altcoins for conservative profiles. Risk budgeting: crypto volatility is 4x that of equities, so a 5% crypto allocation has the risk equivalent of 20% equity. Use cold storage or regulated custodians (Coinbase Prime, Fidelity Digital). Regulatory clarity (SEC spot ETF approval) has reduced institutional friction. Suitable primarily for aggressive profiles; balanced profiles may hold 1-3% Bitcoin only.',
                category: 'risk_advisory' as const,
                tags: ['crypto', 'bitcoin', 'blockchain', 'digital asset', 'ethereum', 'alternative', 'DeFi'],
                author: 'Vikram Reddy',
                publishedDate: '2026-02-05',
                riskProfiles: ['aggressive' as const]
            },
            {
                researchId: 'RES-007',
                title: 'Dividend Aristocrats: Building Reliable Passive Income',
                summary: 'Analysis of companies with 25+ consecutive years of dividend increases. Quality screening, sector diversification, and yield-vs-growth trade-offs.',
                content: 'Dividend aristocrats — S&P 500 companies with 25+ years of consecutive dividend increases — offer resilient income streams. Top picks: Johnson & Johnson (3.1% yield), Procter & Gamble (2.5%), Coca-Cola (3.2%), 3M (5.8%), AbbVie (3.9%). These companies combine pricing power, strong balance sheets, and shareholder commitment. For HNI income portfolios, blend aristocrats (60%) with high-dividend REITs (20%) and preferred stocks (20%) for a blended 4-5% yield. Reinvest dividends for compounding. Tax consideration: qualified dividends taxed at 15-20% vs ordinary income. Suitable for conservative and balanced profiles seeking predictable cash flow.',
                category: 'strategy' as const,
                tags: ['dividend', 'equity', 'income', 'yield', 'conservative', 'blue chip', 'passive income'],
                author: 'Sarah Mitchell',
                publishedDate: '2026-03-05',
                riskProfiles: ['conservative' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-008',
                title: 'Gold & Commodities: The Inflation Hedge Playbook',
                summary: 'Gold at all-time highs, copper surging on electrification demand, and agricultural commodities amid climate disruption. Portfolio positioning guide.',
                content: 'Gold prices have breached $2,400/oz driven by central bank buying and geopolitical uncertainty. We maintain a 5-10% gold allocation for all risk profiles as portfolio insurance. Physical gold ETFs (GLD, SGOL) offer low-cost exposure. Beyond gold: copper and lithium benefit from the electrification mega-trend (EVs, grid infrastructure), while agricultural commodities face supply constraints from climate change. Diversified commodity ETFs (DJP, GSG) provide broad exposure. For Indian HNIs, Sovereign Gold Bonds offer 2.5% annual interest plus gold price appreciation with tax benefits. Commodities reduce portfolio correlation and provide inflation protection across market cycles.',
                category: 'market_outlook' as const,
                tags: ['gold', 'commodities', 'inflation', 'precious metal', 'copper', 'diversification'],
                author: 'Dr. Meera Krishnan',
                publishedDate: '2026-02-20',
                riskProfiles: ['conservative' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-009',
                title: 'US Large Cap Dominance: Valuations & Forward Returns',
                summary: 'The S&P 500 and Magnificent Seven continue to lead global equity returns. Valuation analysis, concentration risk, and expected forward returns.',
                content: "US large-cap equities (S&P 500) have outperformed international markets for 15 consecutive years. The Magnificent Seven (Apple, Microsoft, Nvidia, Amazon, Alphabet, Meta, Tesla) now comprise 30% of the index — a concentration risk. Current S&P 500 P/E of 22x is above the 20-year average of 17x, suggesting moderated forward returns of 6-8% annually. Despite rich valuations, US corporate earnings quality, innovation leadership, and deep capital markets justify a structural overweight. Recommendation: 40% of global equity in US large-caps for balanced profiles, with diversification into equal-weight S&P 500 ETF (RSP) to reduce mega-cap concentration. Nasdaq 100 for growth-tilted portfolios.",
                category: 'market_outlook' as const,
                tags: ['USA', 'S&P 500', 'large cap', 'equity', 'Nasdaq', 'blue chip', 'Dow Jones'],
                author: 'Marcus Chen',
                publishedDate: '2026-01-25',
                riskProfiles: ['balanced' as const, 'aggressive' as const]
            },
            {
                researchId: 'RES-010',
                title: 'Global REITs: Real Estate Income Opportunities',
                summary: 'Real Estate Investment Trusts across US, Europe, and Asia-Pacific. Sector analysis covering data centers, logistics, healthcare, and residential REITs.',
                content: 'Global REITs offer 4-6% dividend yields with inflation-linked rental income. Top sectors: 1) Data center REITs (Equinix, Digital Realty) benefit from AI/cloud demand — 15% revenue growth. 2) Industrial/logistics REITs (Prologis) ride e-commerce and supply chain nearshoring. 3) Healthcare REITs (Welltower) benefit from aging demographics. 4) Residential REITs in supply-constrained markets. Avoid office REITs facing work-from-home headwinds. For Indian HNIs, Embassy REIT and Mindspace REIT provide 7-8% yields on Grade-A commercial property. Allocate 5-10% of portfolio to REITs for real estate exposure without illiquidity. REITs suit conservative and balanced profiles seeking income diversification.',
                category: 'sector_analysis' as const,
                tags: ['real estate', 'REITs', 'income', 'property', 'dividend', 'global', 'data center'],
                author: 'Priya Sharma',
                publishedDate: '2026-02-10',
                riskProfiles: ['conservative' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-011',
                title: 'Healthcare & Biotech: Innovation Pipeline Analysis',
                summary: 'GLP-1 drugs, mRNA platforms, gene therapy, and AI-driven drug discovery are creating a multi-decade growth cycle in healthcare.',
                content: 'Healthcare innovation is accelerating across multiple fronts. GLP-1 weight-loss drugs (Novo Nordisk, Eli Lilly) represent a $100B+ market opportunity by 2030. mRNA technology (Moderna, BioNTech) extends beyond COVID to cancer vaccines and rare diseases. AI-powered drug discovery (Recursion, Exscientia) reduces development timelines by 50%. Gene therapy and CRISPR-based treatments are reaching commercial stage. For HNI portfolios, we recommend: 50% large-cap pharma (J&J, Pfizer, Roche) for stability, 30% biotech ETFs (XBI, IBB) for growth, 20% venture-stage biotech via specialized funds. Healthcare is defensive in downturns and growth-oriented in expansions. Suitable for aggressive and balanced profiles.',
                category: 'sector_analysis' as const,
                tags: ['healthcare', 'biotech', 'pharma', 'growth', 'medical', 'AI', 'innovation'],
                author: 'Ananya Desai',
                publishedDate: '2026-03-08',
                riskProfiles: ['aggressive' as const, 'balanced' as const]
            },
            {
                researchId: 'RES-012',
                title: 'Portfolio Rebalancing: When Science Meets Discipline',
                summary: 'Evidence-based framework for portfolio rebalancing — threshold-based triggers, tax implications, and transaction cost optimization for HNI accounts.',
                content: 'Systematic rebalancing adds 0.5-1.0% annual returns through disciplined buy-low/sell-high behavior. Our recommended framework: 1) Threshold-based rebalancing: trigger when any asset class drifts >5% from target (superior to calendar-based). 2) Use cash flows (dividends, deposits) for organic rebalancing before selling positions. 3) Tax-loss harvesting: offset gains by selling underwater positions, replacing with similar (not identical) ETFs. 4) For Indian HNIs, consider LTCG implications (10% above ₹1 lakh). 5) Rebalancing frequency: quarterly review, rebalance only when thresholds are breached. Transaction costs should not exceed 0.1% of portfolio per rebalance. This applies to all risk profiles — the allocation targets differ, but the rebalancing discipline is universal.',
                category: 'risk_advisory' as const,
                tags: ['rebalancing', 'allocation', 'risk', 'tax', 'portfolio construction', 'diversification', 'drift correction'],
                author: 'Vikram Reddy',
                publishedDate: '2026-01-15',
                riskProfiles: ['conservative' as const, 'balanced' as const, 'aggressive' as const]
            }
        ];

        const researchWithEmbeddings = researchDocs.map(doc => ({
            ...doc,
            embedding: generateEmbedding(`${doc.title} ${doc.summary} ${doc.content}`)
        }));

        const researchCollection = db.collection('investment_research');
        await researchCollection.insertMany(researchWithEmbeddings);

        await researchCollection.createIndex(
            { title: 'text', summary: 'text', tags: 'text' },
            { name: 'research_text_idx', default_language: 'english' }
        );
        await researchCollection.createIndex({ category: 1 }, { name: 'research_category_idx' });
        await researchCollection.createIndex({ riskProfiles: 1 }, { name: 'research_riskprofile_idx' });

        console.log(`✅ Investment research seeded (${researchWithEmbeddings.length} documents with ${EMBEDDING_DIM}-dim vector embeddings).`);
        console.log('   Categories: market_outlook, sector_analysis, strategy, risk_advisory');
        console.log('   Vector search ready — use "smart_research" action to query by natural language.');
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const stack = err instanceof Error ? err.stack : '';
        console.error(`❌ MongoDB seeding failed: ${msg}`);
        console.error(`   Stack: ${stack}`);
        process.exit(1);
    } finally {
        await client.close();
    }
}

seed();
