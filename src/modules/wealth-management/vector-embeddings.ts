/**
 * Local vector embedding utility for investment research.
 *
 * Generates deterministic embeddings from a curated wealth-management vocabulary
 * without requiring external API calls (OpenAI, Cohere, etc.).
 *
 * Each dimension represents a concept cluster. The embedding is built by scanning
 * the input text for matching terms, weighting by specificity, and L2-normalizing.
 *
 * For production use with MongoDB Atlas, replace this with an external embedding
 * model and use the $vectorSearch aggregation stage.
 */

const VOCABULARY: string[][] = [
    ['equity', 'stock', 'shares', 'equities'],
    ['bond', 'fixed-income', 'fixed income', 'treasury', 'debt', 'coupon'],
    ['inflation', 'cpi', 'price rise', 'inflationary', 'purchasing power'],
    ['interest rate', 'fed', 'rbi', 'central bank', 'monetary policy', 'rate hike', 'rate cut'],
    ['technology', 'tech', 'software', 'ai', 'artificial intelligence', 'digital', 'saas'],
    ['healthcare', 'pharma', 'biotech', 'medical', 'health'],
    ['energy', 'oil', 'gas', 'renewable', 'solar', 'wind', 'clean energy'],
    ['real estate', 'reit', 'reits', 'property', 'housing', 'commercial real estate'],
    ['gold', 'commodity', 'commodities', 'precious metal', 'silver'],
    ['cash', 'liquidity', 'money market', 'liquid', 'short-term'],
    ['growth', 'momentum', 'high-growth', 'fast-growing'],
    ['value', 'undervalued', 'bargain', 'deep value', 'intrinsic'],
    ['dividend', 'yield', 'income stream', 'payout', 'distribution'],
    ['risk', 'downside', 'volatility', 'drawdown', 'risk-adjusted'],
    ['diversification', 'diversify', 'spread', 'correlation', 'uncorrelated'],
    ['emerging market', 'developing', 'frontier market'],
    ['india', 'indian', 'nifty', 'sensex', 'nse'],
    ['usa', 'us market', 'american', 's&p', 'nasdaq', 'dow jones', 'wall street'],
    ['europe', 'european', 'eu', 'euro', 'ftse', 'eurozone'],
    ['china', 'chinese', 'shanghai', 'hang seng'],
    ['crypto', 'bitcoin', 'blockchain', 'digital asset', 'ethereum', 'defi'],
    ['esg', 'sustainable', 'green', 'ethical', 'impact investing', 'climate'],
    ['alternative', 'hedge fund', 'private equity', 'venture capital'],
    ['etf', 'index fund', 'passive', 'tracker', 'low-cost'],
    ['recession', 'downturn', 'slowdown', 'contraction', 'economic decline'],
    ['recovery', 'expansion', 'upturn', 'rebound', 'economic growth'],
    ['bull market', 'rally', 'uptrend', 'bullish'],
    ['bear market', 'correction', 'decline', 'bearish', 'sell-off'],
    ['small cap', 'micro cap', 'small company'],
    ['large cap', 'mega cap', 'blue chip'],
    ['sector rotation', 'cyclical', 'defensive sector'],
    ['tax', 'taxation', 'capital gains', 'tax efficient', 'tax-loss harvesting'],
    ['retirement', 'pension', 'superannuation', '401k', 'ira'],
    ['allocation', 'asset allocation', 'portfolio construction', 'strategic allocation'],
    ['rebalancing', 'rebalance', 'portfolio adjustment', 'drift correction'],
    ['global', 'international', 'cross-border', 'worldwide', 'multi-region'],
    ['conservative', 'preservation', 'capital protection', 'safety', 'low-risk'],
    ['aggressive', 'high-risk', 'speculative', 'leveraged', 'concentrated'],
    ['infrastructure', 'utilities', 'transportation', 'public works'],
    ['geopolitical', 'trade war', 'sanctions', 'political risk', 'regulation'],
];

export const EMBEDDING_DIM = VOCABULARY.length;

/**
 * Generate an embedding vector from text using term-frequency scoring.
 * Each dimension's score is based on how many vocabulary terms for that
 * concept cluster appear in the text, weighted by term specificity (length).
 */
export function generateEmbedding(text: string): number[] {
    if (typeof text !== 'string' || !text.trim()) {
        return new Array(VOCABULARY.length).fill(0);
    }
    const lower = text.toLowerCase();
    const vec = new Array(VOCABULARY.length).fill(0);

    for (let i = 0; i < VOCABULARY.length; i++) {
        let score = 0;
        for (const term of VOCABULARY[i]) {
            const termLower = term.toLowerCase();
            let startIdx = 0;
            let count = 0;
            while ((startIdx = lower.indexOf(termLower, startIdx)) !== -1) {
                count++;
                startIdx += termLower.length;
            }
            if (count > 0) {
                score += count * (termLower.length / 4);
            }
        }
        vec[i] = score;
    }

    const mag = Math.sqrt(vec.reduce((s: number, v: number) => s + v * v, 0));
    if (mag > 0) {
        for (let i = 0; i < vec.length; i++) {
            vec[i] = Math.round((vec[i] / mag) * 100000) / 100000;
        }
    }

    return vec;
}

/** Cosine similarity between two vectors (both assumed L2-normalized). */
export function cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;
    let dot = 0, magA = 0, magB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        magA += a[i] * a[i];
        magB += b[i] * b[i];
    }
    magA = Math.sqrt(magA);
    magB = Math.sqrt(magB);
    if (magA === 0 || magB === 0) return 0;
    return dot / (magA * magB);
}
