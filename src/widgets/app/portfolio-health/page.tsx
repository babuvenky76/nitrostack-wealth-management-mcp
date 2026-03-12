'use client';

/**
 * Portfolio Health Widget
 *
 * All interactive UI lives here (right panel). The Studio left panel only has action + clientId.
 * - list_customers → scrollable customer dashboard with search, filters, and inline detail view
 * - health_analysis → portfolio allocation view with manual target overrides and rebalance
 * - simulate_rebalance → proposed trades view
 */

import { useState, useEffect, useCallback } from 'react';
import { useWidgetSDK, useTheme } from '@nitrostack/widgets';

const TOOL = 'Wealth Portfolio Manager';

const ACT = {
    LIST:     'List Customers \u2014 Browse all client portfolios with search & filters',
    HEALTH:   'Health Analysis \u2014 Allocation drift, AI recommendations & governing rules',
    SIMULATE: 'Simulate Rebalance \u2014 Adjust targets, validate & model optimal trades',
    EXECUTE:  'Execute Rebalance \u2014 Confirm and fill rebalance orders',
    RESEARCH: 'Smart Research \u2014 AI-powered investment research via MongoDB vector search'
};

interface CustomerSummary {
    clientId: string;
    clientName: string;
    healthScore: number;
    totalValue: number;
    currency: string;
    riskProfile?: string;
    lastRebalanceDate?: string;
    assetCount?: number;
    score?: number;
}

interface SearchResult {
    customers: CustomerSummary[];
    facets?: { riskProfile: Array<{ value: string; count: number }>; currency: Array<{ value: string; count: number }> };
    searchTerms: string[];
}

interface PortfolioData {
    clientId: string;
    name: string;
    healthScore: number;
    currency: string;
    totalValue: number;
    driftSummary: string;
    lastRebalanceDate?: string;
    governingRulesSummary?: string;
    assets: Array<{
        symbol: string;
        category?: string;
        weight: number;
        targetWeight: number;
        recommendationReason?: string;
    }>;
    categoryBounds?: Record<string, { min: number; max: number }>;
    maxSinglePositionPct?: number;
}

interface Trade { symbol: string; action: string; quantity: number; reason: string; }
interface RebalanceResult { proposalId: string; trades: Trade[]; summary: { totalValueToMove: number; impactOnHealthScore: number }; }

interface ResearchItem {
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
}

interface ResearchOutput {
    researchResults: ResearchItem[];
    query: string;
    embeddingDim: number;
    totalDocsScanned: number;
    searchMethod: string;
    portfolioInsight?: string | null;
    searchSource?: 'database' | 'research';
    sourceNote?: string;
}

function parseToolResult<T = any>(result: any): T | null {
    if (result == null) return null;
    if (typeof result === 'object' && (Array.isArray(result.assets) || Array.isArray(result.customers) || result.proposalId || Array.isArray(result.trades) || Array.isArray(result.researchResults))) return result as T;
    if (result.structuredContent != null) return result.structuredContent as T;
    if (Array.isArray(result.content)) {
        const t = result.content.find((c: any) => c?.type === 'text' && c?.text);
        if (t?.text) { try { const p = JSON.parse(t.text); if (p && typeof p === 'object') return p as T; } catch (e) { console.warn('[Widget] Failed to parse tool text content:', e); } }
    }
    if (typeof result === 'string') { try { return JSON.parse(result) as T; } catch (e) { console.warn('[Widget] Failed to parse raw string result:', e); } }
    return null;
}

export default function PortfolioHealthWidget() {
    const theme = useTheme();
    const { getToolOutput, isReady, callTool } = useWidgetSDK();
    const isDark = theme === 'dark';

    const [customerList, setCustomerList] = useState<CustomerSummary[]>([]);
    const [detailResult, setDetailResult] = useState<PortfolioData | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [rebalanceData, setRebalanceData] = useState<RebalanceResult | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [searchQuery, setSearchQuery] = useState('');
    const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
    const [searchLoading, setSearchLoading] = useState(false);
    const [searchNoMatch, setSearchNoMatch] = useState<string | null>(null);
    const [facetRisk, setFacetRisk] = useState('');
    const [facetCurrency, setFacetCurrency] = useState('');

    const [adjustedTargets, setAdjustedTargets] = useState<Record<string, number>>({});
    const [editingTargets, setEditingTargets] = useState<Record<string, string>>({});

    const rawOutput = getToolOutput<any>();

    const ERROR_MAP: Record<string, { icon: string; title: string; color: string; bgDark: string; bgLight: string; borderDark: string; borderLight: string; suggestion: string }> = {
        MISSING_CLIENT_ID:    { icon: '⚠️', title: 'Client ID Required',       color: 'warning', bgDark: '#1e293b', bgLight: '#fffbeb', borderDark: '#854d0e', borderLight: '#fde68a', suggestion: 'Enter a valid Client ID in the left panel and click Execute Tool again.' },
        PORTFOLIO_NOT_FOUND:  { icon: '🔍', title: 'Client Not Found',         color: 'warning', bgDark: '#1e293b', bgLight: '#fffbeb', borderDark: '#854d0e', borderLight: '#fde68a', suggestion: 'Double-check the Client ID spelling. Use "List Customers" to browse available clients.' },
        NO_TRADES:            { icon: '📋', title: 'No Trades Available',       color: 'info',    bgDark: '#1e293b', bgLight: '#eff6ff', borderDark: '#1e40af', borderLight: '#bfdbfe', suggestion: 'Run "Simulate Rebalance" first to generate a trade proposal before executing.' },
        EXECUTION_FAILED:     { icon: '❌', title: 'Execution Failed',          color: 'error',   bgDark: '#450a0a', bgLight: '#fef2f2', borderDark: '#7f1d1d', borderLight: '#fecaca', suggestion: 'Please retry. If the issue persists, check the server logs or contact support.' },
        INVALID_ACTION:       { icon: '❓', title: 'Invalid Action',            color: 'warning', bgDark: '#1e293b', bgLight: '#fffbeb', borderDark: '#854d0e', borderLight: '#fde68a', suggestion: 'Select a valid action from the dropdown in the left panel.' },
        TRADE_FAILED:         { icon: '❌', title: 'Trade Failed',              color: 'error',   bgDark: '#450a0a', bgLight: '#fef2f2', borderDark: '#7f1d1d', borderLight: '#fecaca', suggestion: 'Verify account balance and symbol validity, then retry.' },
        DB_OFFLINE:           { icon: '🔌', title: 'Database Unavailable',      color: 'error',   bgDark: '#450a0a', bgLight: '#fef2f2', borderDark: '#7f1d1d', borderLight: '#fecaca', suggestion: 'Ensure MongoDB is running. Check MONGODB_URI in your .env file.' },
        INSUFFICIENT_CLEARANCE: { icon: '🔒', title: 'Access Denied',          color: 'warning', bgDark: '#1e293b', bgLight: '#fffbeb', borderDark: '#854d0e', borderLight: '#fde68a', suggestion: 'This action requires Manager or Executive clearance. Contact your administrator.' },
        SYSTEM_ERROR:         { icon: '⚙️', title: 'System Error',             color: 'error',   bgDark: '#450a0a', bgLight: '#fef2f2', borderDark: '#7f1d1d', borderLight: '#fecaca', suggestion: 'An unexpected error occurred. Please retry or check the server logs.' }
    };

    function extractPayload(raw: any): any {
        if (!raw) return null;
        if (raw.content && Array.isArray(raw.content)) {
            const t = raw.content.find((c: any) => c?.type === 'text' && c?.text);
            if (t?.text) { try { return JSON.parse(t.text); } catch (e) { console.warn('[Widget] Failed to parse tool text:', e); } }
        }
        if (raw.structuredContent && typeof raw.structuredContent === 'object') return raw.structuredContent;
        return raw;
    }

    const payload = extractPayload(rawOutput);
    const errorCode = payload?.error || payload?.code || (payload?.status === 'ERROR' ? 'SYSTEM_ERROR' : null);
    let data: any = errorCode ? null : payload;
    let toolError: { code: string; message: string; hints?: string[]; suggestion?: string } | null = null;

    if (errorCode) {
        toolError = {
            code: errorCode,
            message: payload?.message || payload?.details || 'An error occurred.',
            hints: payload?.seededClients,
            suggestion: payload?.suggestion
        };
    }

    const isListOutput = data && Array.isArray(data.customers);
    const isHealthData = data && typeof data.healthScore === 'number' && Array.isArray(data.assets);
    const isRebalanceOutput = data && typeof data.proposalId === 'string' && Array.isArray(data.trades);
    const isExecuteOutput = data && data.status === 'executed' && Array.isArray(data.trades);
    const isResearchOutput = data && Array.isArray(data.researchResults);

    const customerDataKey = isListOutput ? data.customers?.map((c: any) => c.clientId).join(',') : '';
    useEffect(() => {
        if (isListOutput && data.customers?.length) setCustomerList(data.customers);
    }, [customerDataKey]);

    // ── Search (runs inside widget via callTool) ──
    const runSearch = useCallback(async () => {
        const q = searchQuery.trim();
        if (!q && !facetRisk && !facetCurrency) { setSearchResult(null); setSearchNoMatch(null); return; }
        setSearchLoading(true); setError(null); setSearchNoMatch(null);
        try {
            const r = await callTool(TOOL, { 'Action': ACT.LIST, searchText: q || undefined, riskProfile: facetRisk || undefined, currency: facetCurrency || undefined, includeFacets: true });
            const parsed = parseToolResult<SearchResult & { error?: string; message?: string }>(r);
            if (parsed?.error) { setError(parsed.message || parsed.error); }
            else if (parsed && Array.isArray(parsed.customers)) {
                if (parsed.customers.length > 0) { setSearchResult(parsed); setSearchNoMatch(null); }
                else { setSearchResult(null); setSearchNoMatch(q ? `No matches for "${q}".` : 'No customers match the selected filters.'); }
            } else { setSearchNoMatch('No results found.'); }
        } catch (e: any) { setError(e.message || 'Search failed'); }
        finally { setSearchLoading(false); }
    }, [searchQuery, facetRisk, facetCurrency, callTool]);

    const fetchDetail = async (clientId: string) => {
        setDetailLoading(true); setDetailResult(null); setRebalanceData(null); setError(null); setAdjustedTargets({}); setEditingTargets({});
        try {
            const r = await callTool(TOOL, { 'Action': ACT.HEALTH, 'Client ID': clientId });
            const parsed = parseToolResult<PortfolioData & { error?: string; message?: string }>(r);
            if (parsed?.error) setError(parsed.message || parsed.error);
            else if (parsed && typeof parsed.healthScore === 'number') setDetailResult(parsed);
            else setError('Could not load details for this client.');
        } catch (e: any) { setError(e.message || 'Failed to load details'); }
        finally { setDetailLoading(false); }
    };

    const handleRebalance = async (clientId: string) => {
        setLoading(true); setError(null);
        try {
            const r = await callTool(TOOL, { 'Action': ACT.SIMULATE, 'Client ID': clientId });
            const parsed = parseToolResult<RebalanceResult>(r);
            if (parsed) setRebalanceData(parsed);
        } catch (e: any) { setError(e.message || 'Failed to simulate rebalance'); }
        finally { setLoading(false); }
    };

    const displayCustomers: CustomerSummary[] = searchResult ? searchResult.customers : (isListOutput && data?.customers?.length ? data.customers as CustomerSummary[] : customerList);
    const displayFacets = searchResult?.facets ?? (customerList.length > 0 ? (() => {
        const byRisk: Record<string, number> = {}; const byCur: Record<string, number> = {};
        customerList.forEach(c => { byRisk[c.riskProfile || ''] = (byRisk[c.riskProfile || ''] || 0) + 1; byCur[c.currency || ''] = (byCur[c.currency || ''] || 0) + 1; });
        return { riskProfile: Object.entries(byRisk).map(([value, count]) => ({ value, count })), currency: Object.entries(byCur).map(([value, count]) => ({ value, count })) };
    })() : null);
    const hlTerms = searchResult?.searchTerms ?? [];

    function hl(text: string): React.ReactNode {
        if (!hlTerms.length) return text;
        const re = new RegExp(`(${hlTerms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
        const parts = text.split(re);
        return parts.map((p, i) => i % 2 === 1 ? <mark key={i} style={{ backgroundColor: isDark ? '#4d7c0f' : '#fef08a', padding: '0 2px', borderRadius: '2px' }}>{p}</mark> : p);
    }

    if (!isReady && !rawOutput) return <div style={{ padding: '16px', background: isDark ? '#1e293b' : '#f1f5f9', borderRadius: '12px' }}>Initializing…</div>;

    if (toolError) {
        const errMeta = ERROR_MAP[toolError.code] || ERROR_MAP.SYSTEM_ERROR;
        const fg = isDark ? '#f1f5f9' : '#1e293b';
        const suggestion = toolError.suggestion || errMeta.suggestion;
        return (
            <div style={{ padding: '24px 20px', margin: '12px', borderRadius: '14px', background: isDark ? errMeta.bgDark : errMeta.bgLight, border: `1px solid ${isDark ? errMeta.borderDark : errMeta.borderLight}`, color: fg, overflowWrap: 'break-word', wordBreak: 'break-word' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <span style={{ fontSize: '24px', flexShrink: 0 }}>{errMeta.icon}</span>
                    <span style={{ fontSize: '16px', fontWeight: 700 }}>{errMeta.title}</span>
                </div>
                <div style={{ fontSize: '14px', marginBottom: '14px', lineHeight: 1.7, opacity: 0.9, whiteSpace: 'pre-wrap' }}>{toolError.message}</div>
                <div style={{ fontSize: '13px', padding: '12px 14px', borderRadius: '8px', background: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                    <strong>What to do:</strong> {suggestion}
                </div>
                {toolError.hints && toolError.hints.length > 0 && (
                    <div style={{ marginTop: '12px', fontSize: '12px', opacity: 0.85, lineHeight: 1.8 }}>
                        Available clients:{' '}
                        {toolError.hints.map((h, i) => (
                            <code key={i} style={{ background: isDark ? '#334155' : '#e2e8f0', padding: '2px 8px', borderRadius: '4px', marginRight: '6px', fontSize: '12px' }}>{h}</code>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // ── Scrollable wrapper for all output ──
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
        <div style={{
            height: '100%', maxHeight: '100vh', overflowY: 'auto',
            padding: '20px',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            color: isDark ? '#f1f5f9' : '#1e293b',
            background: isDark ? '#0f172a' : '#ffffff',
            borderRadius: '12px',
            position: 'relative'
        }}>
            {children}
            {error && <div style={{ marginTop: '16px', padding: '12px', borderRadius: '8px', backgroundColor: isDark ? '#7f1d1d' : '#fef2f2', border: `1px solid ${isDark ? '#991b1b' : '#fecaca'}`, color: isDark ? '#fca5a5' : '#b91c1c', fontSize: '13px' }}>{error}</div>}
            <HelpOverlay isDark={isDark} />
        </div>
    );

    // ════════════════════════════════════════════════════
    //  CUSTOMER DASHBOARD (list_customers)
    // ════════════════════════════════════════════════════
    if (isListOutput || customerList.length > 0) {
        return (
            <Wrapper>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                    <span style={{ fontSize: '22px' }}>👥</span>
                    <h2 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0 }}>Customer Dashboard</h2>
                    <span style={{ fontSize: '12px', opacity: 0.5, marginLeft: 'auto' }}>{displayCustomers.length} customer{displayCustomers.length !== 1 ? 's' : ''}</span>
                </div>
                <p style={{ fontSize: '12px', opacity: 0.7, marginBottom: '14px', lineHeight: 1.5 }}>
                    Search by name or ID, filter by tags, or click <strong>View details</strong> for full portfolio breakdown.
                </p>

                {/* Search bar */}
                <div style={{ marginBottom: '12px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '180px', position: 'relative' }}>
                        <input type="text" placeholder="Search by name or client ID…" value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && runSearch()}
                            style={{ width: '100%', padding: '10px 14px 10px 36px', borderRadius: '8px', border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, background: isDark ? '#1e293b' : '#fff', color: isDark ? '#f1f5f9' : '#1e293b', fontSize: '14px', boxSizing: 'border-box' }} />
                        <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', fontSize: '14px', opacity: 0.5, pointerEvents: 'none' }}>🔍</span>
                    </div>
                    <button type="button" onClick={runSearch} disabled={searchLoading || (!searchQuery.trim() && !facetRisk && !facetCurrency)}
                        style={{ padding: '10px 18px', borderRadius: '8px', border: 'none', background: (searchQuery.trim() || facetRisk || facetCurrency) ? '#3b82f6' : (isDark ? '#334155' : '#e2e8f0'), color: (searchQuery.trim() || facetRisk || facetCurrency) ? '#fff' : (isDark ? '#64748b' : '#94a3b8'), fontWeight: 600, cursor: (searchQuery.trim() || facetRisk || facetCurrency) && !searchLoading ? 'pointer' : 'default', fontSize: '13px' }}>
                        {searchLoading ? 'Searching…' : 'Search'}
                    </button>
                    {(searchQuery.trim() || facetRisk || facetCurrency) && (
                        <button type="button" onClick={() => { setSearchQuery(''); setFacetRisk(''); setFacetCurrency(''); setSearchResult(null); setSearchNoMatch(null); }}
                            style={{ padding: '10px 14px', borderRadius: '8px', border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, background: 'transparent', color: isDark ? '#94a3b8' : '#64748b', cursor: 'pointer', fontSize: '12px' }}>
                            ✕ Clear
                        </button>
                    )}
                </div>

                {searchNoMatch && <div style={{ marginBottom: '12px', padding: '10px 14px', borderRadius: '8px', background: isDark ? '#1e3a5f' : '#eff6ff', border: `1px solid ${isDark ? '#334155' : '#bfdbfe'}`, color: isDark ? '#93c5fd' : '#1e40af', fontSize: '13px' }}>{searchNoMatch}</div>}

                {/* Facet tags */}
                {displayFacets && (
                    <div style={{ marginBottom: '14px', display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: '12px', fontWeight: 600, opacity: 0.8 }}>Filter by:</span>
                        {displayFacets.riskProfile?.map(f => (
                            <button key={f.value} type="button" onClick={() => { setFacetRisk(facetRisk === f.value ? '' : f.value); setTimeout(runSearch, 50); }}
                                style={{ padding: '4px 10px', fontSize: '11px', borderRadius: '14px', border: `1px solid ${facetRisk === f.value ? '#22c55e' : (isDark ? '#475569' : '#94a3b8')}`, background: facetRisk === f.value ? (isDark ? '#14532d' : '#dcfce7') : 'transparent', color: isDark ? '#e2e8f0' : '#334155', cursor: 'pointer' }}>
                                {f.value} ({f.count})
                            </button>
                        ))}
                        <span style={{ opacity: 0.3 }}>|</span>
                        {displayFacets.currency?.map(f => (
                            <button key={f.value} type="button" onClick={() => { setFacetCurrency(facetCurrency === f.value ? '' : f.value); setTimeout(runSearch, 50); }}
                                style={{ padding: '4px 10px', fontSize: '11px', borderRadius: '14px', border: `1px solid ${facetCurrency === f.value ? '#22c55e' : (isDark ? '#475569' : '#94a3b8')}`, background: facetCurrency === f.value ? (isDark ? '#14532d' : '#dcfce7') : 'transparent', color: isDark ? '#e2e8f0' : '#334155', cursor: 'pointer' }}>
                                {f.value} ({f.count})
                            </button>
                        ))}
                    </div>
                )}

                {/* Customer table */}
                <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                        <thead>
                            <tr style={{ borderBottom: `2px solid ${isDark ? '#334155' : '#e2e8f0'}`, background: isDark ? '#0f172a' : '#f8fafc' }}>
                                <th style={{ textAlign: 'left', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Client</th>
                                <th style={{ textAlign: 'left', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>ID</th>
                                <th style={{ textAlign: 'center', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Health</th>
                                <th style={{ textAlign: 'right', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Value</th>
                                <th style={{ textAlign: 'center', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Currency</th>
                                <th style={{ textAlign: 'center', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Risk Profile</th>
                                <th style={{ textAlign: 'center', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Assets</th>
                                <th style={{ textAlign: 'center', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}>Last Rebalance</th>
                                <th style={{ textAlign: 'center', padding: '10px 8px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px', opacity: 0.7 }}></th>
                            </tr>
                        </thead>
                        <tbody>
                            {displayCustomers.map(c => {
                                const riskColor = c.riskProfile === 'aggressive' ? { bg: isDark ? '#451a1a' : '#fef2f2', fg: isDark ? '#fca5a5' : '#991b1b' }
                                    : c.riskProfile === 'conservative' ? { bg: isDark ? '#1e3a5f' : '#eff6ff', fg: isDark ? '#93c5fd' : '#1e40af' }
                                    : { bg: isDark ? '#14532d' : '#f0fdf4', fg: isDark ? '#86efac' : '#166534' };
                                return (
                                    <tr key={c.clientId} onDoubleClick={() => fetchDetail(c.clientId)} title="Double-click to view full details"
                                        style={{ borderBottom: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`, cursor: 'pointer', transition: 'background 0.15s' }}
                                        onMouseEnter={e => (e.currentTarget.style.background = isDark ? '#1e293b' : '#f1f5f9')}
                                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                        <td style={{ padding: '10px 8px', fontWeight: 600 }}>{hl(c.clientName)}</td>
                                        <td style={{ padding: '10px 8px', opacity: 0.8, fontSize: '12px', fontFamily: 'monospace' }}>{hl(c.clientId)}</td>
                                        <td style={{ padding: '10px 8px', textAlign: 'center' }}>
                                            <span style={{ padding: '2px 8px', borderRadius: '12px', backgroundColor: c.healthScore >= 80 ? '#065f46' : c.healthScore >= 60 ? '#92400e' : '#991b1b', color: 'white', fontSize: '12px', fontWeight: 600 }}>{c.healthScore}/100</span>
                                        </td>
                                        <td style={{ padding: '10px 8px', textAlign: 'right', fontSize: '13px', fontWeight: 600 }}>{c.totalValue?.toLocaleString()}</td>
                                        <td style={{ padding: '10px 8px', textAlign: 'center', fontSize: '12px', fontWeight: 600 }}>{c.currency}</td>
                                        <td style={{ padding: '10px 8px', textAlign: 'center' }}>
                                            <span style={{ padding: '2px 10px', borderRadius: '10px', fontSize: '11px', fontWeight: 600, backgroundColor: riskColor.bg, color: riskColor.fg }}>{c.riskProfile}</span>
                                        </td>
                                        <td style={{ padding: '10px 8px', textAlign: 'center', fontSize: '12px' }}>{c.assetCount ?? '—'}</td>
                                        <td style={{ padding: '10px 8px', textAlign: 'center', fontSize: '12px', opacity: 0.7 }}>
                                            {c.lastRebalanceDate ? new Date(c.lastRebalanceDate).toLocaleDateString() : '—'}
                                        </td>
                                        <td style={{ padding: '10px 8px', textAlign: 'center' }}>
                                            <button type="button" onClick={e => { e.stopPropagation(); fetchDetail(c.clientId); }}
                                                style={{ padding: '5px 12px', fontSize: '12px', borderRadius: '6px', border: `1px solid ${isDark ? '#475569' : '#94a3b8'}`, background: isDark ? '#1e293b' : '#f1f5f9', color: isDark ? '#e2e8f0' : '#334155', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                                View details
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {detailLoading && <div style={{ padding: '16px', textAlign: 'center', background: isDark ? '#1e293b' : '#f1f5f9', borderRadius: '8px' }}>Loading customer details…</div>}

                {/* ── Inline detail panel ── */}
                {detailResult && !detailLoading && <DetailPanel data={detailResult} isDark={isDark} onRebalance={() => handleRebalance(detailResult.clientId)} rebalanceLoading={loading} rebalanceData={rebalanceData} adjustedTargets={adjustedTargets} setAdjustedTargets={setAdjustedTargets} editingTargets={editingTargets} setEditingTargets={setEditingTargets} />}
            </Wrapper>
        );
    }

    // ════════════════════════════════════════════════════
    //  HEALTH ANALYSIS (standalone, from left panel)
    // ════════════════════════════════════════════════════
    if (isHealthData) {
        return (
            <Wrapper>
                <DetailPanel data={data as PortfolioData} isDark={isDark} onRebalance={() => handleRebalance((data as PortfolioData).clientId)} rebalanceLoading={loading} rebalanceData={rebalanceData} adjustedTargets={adjustedTargets} setAdjustedTargets={setAdjustedTargets} editingTargets={editingTargets} setEditingTargets={setEditingTargets} />
            </Wrapper>
        );
    }

    // ════════════════════════════════════════════════════
    //  REBALANCE (standalone, from left panel)
    // ════════════════════════════════════════════════════
    if (isRebalanceOutput) {
        const rebal = data as RebalanceResult;
        return (
            <Wrapper>
                <RebalancePanel rebal={rebal} isDark={isDark} />
            </Wrapper>
        );
    }

    // ════════════════════════════════════════════════════
    //  SMART RESEARCH (MongoDB Vector Search)
    // ════════════════════════════════════════════════════
    if (isResearchOutput) {
        return (
            <Wrapper>
                <ResearchPanel data={data as ResearchOutput} isDark={isDark} callTool={callTool} />
            </Wrapper>
        );
    }

    // ════════════════════════════════════════════════════
    //  EXECUTE CONFIRMATION
    // ════════════════════════════════════════════════════
    if (isExecuteOutput) {
        const execData = data as { status: string; message: string; trades: Trade[] };
        return (
            <Wrapper>
                <div style={{ padding: '20px', borderRadius: '12px', backgroundColor: isDark ? '#1e293b' : '#f0fdf4', border: `1px solid ${isDark ? '#334155' : '#bbf7d0'}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                        <span style={{ fontSize: '28px' }}>✅</span>
                        <div>
                            <h2 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0, color: isDark ? '#4ade80' : '#166534' }}>Rebalance Executed</h2>
                            <p style={{ fontSize: '13px', margin: '4px 0 0', opacity: 0.8 }}>{execData.message}</p>
                        </div>
                    </div>
                    <h4 style={{ fontSize: '13px', fontWeight: 600, marginBottom: '10px', opacity: 0.7 }}>Trades Filled</h4>
                    {execData.trades.map((trade, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', marginBottom: '6px', borderRadius: '8px', backgroundColor: isDark ? '#0f172a' : '#ffffff', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                            <div>
                                <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold', backgroundColor: trade.action === 'buy' ? '#065f46' : '#991b1b', color: 'white', marginRight: '8px' }}>{trade.action.toUpperCase()}</span>
                                <strong>{trade.symbol}</strong>
                            </div>
                            <div style={{ textAlign: 'right', fontSize: '12px' }}>
                                <div>{trade.quantity} shares</div>
                                <div style={{ opacity: 0.6 }}>{trade.reason}</div>
                            </div>
                        </div>
                    ))}
                </div>
            </Wrapper>
        );
    }

    // ════════════════════════════════════════════════════
    //  EMPTY STATE
    // ════════════════════════════════════════════════════
    return (
        <Wrapper>
            <div style={{ textAlign: 'center', padding: '40px 20px', opacity: 0.7 }}>
                <div style={{ fontSize: '40px', marginBottom: '12px' }}>💎</div>
                <div style={{ fontSize: '16px', fontWeight: 600, marginBottom: '8px' }}>Wealth Portfolio Manager</div>
                <div style={{ fontSize: '13px', lineHeight: 1.6 }}>
                    Select an action from the left panel and click <strong>Execute Tool</strong>.<br />
                    Start with <strong>List customers</strong> to browse portfolios, <strong>Smart Research</strong> for AI-powered research, or enter a <strong>Client ID</strong> for health analysis.
                </div>
            </div>
        </Wrapper>
    );
}

// ═══════════════════════════════════════════════════════
//  DETAIL PANEL — full portfolio view with target editing
// ═══════════════════════════════════════════════════════
function DetailPanel({ data, isDark, onRebalance, rebalanceLoading, rebalanceData, adjustedTargets, setAdjustedTargets, editingTargets, setEditingTargets }: {
    data: PortfolioData; isDark: boolean;
    onRebalance: () => void; rebalanceLoading: boolean; rebalanceData: RebalanceResult | null;
    adjustedTargets: Record<string, number>; setAdjustedTargets: (v: Record<string, number> | ((p: Record<string, number>) => Record<string, number>)) => void;
    editingTargets: Record<string, string>; setEditingTargets: (v: Record<string, string> | ((p: Record<string, string>) => Record<string, string>)) => void;
}) {
    const { name, healthScore, totalValue, driftSummary, assets, currency, categoryBounds = {}, maxSinglePositionPct = 25, lastRebalanceDate, governingRulesSummary } = data;

    const [validated, setValidated] = useState(false);
    const [validationMsg, setValidationMsg] = useState<string | null>(null);
    const [deviationWarnings, setDeviationWarnings] = useState<Array<{ symbol: string; reason: string }>>([]);

    const getDisplayValue = (symbol: string): string => {
        if (editingTargets.hasOwnProperty(symbol)) return editingTargets[symbol];
        if (adjustedTargets[symbol] !== undefined) return String(adjustedTargets[symbol]);
        const a = assets.find(x => x.symbol === symbol);
        return String(a?.targetWeight ?? 0);
    };

    const DEVIATION_THRESHOLD = 15;

    const runValidation = (): boolean => {
        const issues: string[] = [];
        let total = 0;
        let hasBlank = false;
        assets.forEach(a => {
            const raw = getDisplayValue(a.symbol);
            if (raw.trim() === '') { hasBlank = true; return; }
            const n = parseFloat(raw);
            if (Number.isNaN(n)) { issues.push(`${a.symbol}: "${raw}" is not a valid number.`); return; }
            if (n < 0) { issues.push(`${a.symbol}: value cannot be negative.`); return; }
            total += n;
        });
        if (hasBlank) issues.unshift('One or more fields are blank — please enter a value for every asset.');
        if (issues.length === 0 && Math.abs(total - 100) >= 0.5) {
            issues.push(`Total allocation is ${total.toFixed(1)}% — it must equal exactly 100%.`);
        }
        if (issues.length > 0) {
            setValidationMsg(issues.join('\n'));
            setValidated(false);
            return false;
        }

        const devs: Array<{ symbol: string; reason: string }> = [];
        assets.forEach(a => {
            const t = parseFloat(getDisplayValue(a.symbol));
            const reasons: string[] = [];
            if (Math.abs(t - a.targetWeight) > DEVIATION_THRESHOLD) reasons.push(`Target ${t}% deviates >${DEVIATION_THRESHOLD}% from recommended ${a.targetWeight}%.`);
            const b = a.category && categoryBounds[a.category];
            if (b && (t < b.min || t > b.max)) reasons.push(`${a.category}: ${t}% outside policy range ${b.min}–${b.max}%.`);
            if (t > maxSinglePositionPct) reasons.push(`${t}% exceeds single-position cap (${maxSinglePositionPct}%).`);
            if (reasons.length) devs.push({ symbol: a.symbol, reason: reasons.join(' ') });
        });
        setDeviationWarnings(devs);
        setValidationMsg(null);
        setValidated(true);
        return true;
    };

    const handleButtonClick = () => {
        if (!validated) {
            runValidation();
        } else {
            onRebalance();
        }
    };

    useEffect(() => {
        setValidated(false);
        setValidationMsg(null);
        setDeviationWarnings([]);
    }, [editingTargets]);

    return (
        <div style={{ marginTop: '24px', padding: '20px', borderTop: `2px solid ${isDark ? '#334155' : '#e2e8f0'}`, background: isDark ? '#1e293b' : '#f8fafc', borderRadius: '12px' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div>
                    <h3 style={{ fontSize: '18px', fontWeight: 'bold', margin: 0 }}>{name}</h3>
                    <span style={{ fontSize: '12px', opacity: 0.6 }}>{data.clientId}</span>
                </div>
                <span style={{ padding: '8px 14px', borderRadius: '20px', backgroundColor: healthScore >= 80 ? '#065f46' : healthScore >= 60 ? '#92400e' : '#991b1b', color: 'white', fontWeight: 'bold', fontSize: '14px' }}>
                    {healthScore}/100
                </span>
            </div>

            {/* Key metrics */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                <div style={{ padding: '10px', borderRadius: '8px', background: isDark ? '#0f172a' : '#fff', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                    <div style={{ fontSize: '11px', opacity: 0.6 }}>Portfolio Value</div>
                    <div style={{ fontSize: '16px', fontWeight: 'bold' }}>{currency} {totalValue?.toLocaleString()}</div>
                </div>
                <div style={{ padding: '10px', borderRadius: '8px', background: isDark ? '#0f172a' : '#fff', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                    <div style={{ fontSize: '11px', opacity: 0.6 }}>Status</div>
                    <div style={{ fontSize: '14px', fontWeight: 600 }}>{driftSummary}</div>
                </div>
                {lastRebalanceDate && (
                    <div style={{ padding: '10px', borderRadius: '8px', background: isDark ? '#0f172a' : '#fff', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                        <div style={{ fontSize: '11px', opacity: 0.6 }}>Last Rebalance</div>
                        <div style={{ fontSize: '14px', fontWeight: 600 }}>{new Date(lastRebalanceDate).toLocaleDateString()}</div>
                    </div>
                )}
            </div>

            {governingRulesSummary && (
                <div style={{ marginBottom: '16px', padding: '10px 12px', borderRadius: '8px', background: isDark ? '#0f172a' : '#eff6ff', border: `1px solid ${isDark ? '#334155' : '#bfdbfe'}`, fontSize: '12px' }}>
                    <strong>Governing rules:</strong> {governingRulesSummary}
                </div>
            )}

            {/* Asset allocation */}
            <h4 style={{ fontSize: '14px', fontWeight: 'bold', marginBottom: '10px', opacity: 0.8 }}>Asset Allocation</h4>
            <p style={{ fontSize: '11px', opacity: 0.6, marginBottom: '12px' }}>
                Adjust "Your target" to override. Hover the recommended badge for the reason. Press Enter or click away to confirm. Your choice is final.
            </p>

            {assets.map(asset => {
                const rec = asset.targetWeight;
                const displayVal = getDisplayValue(asset.symbol);
                const parsed = parseFloat(displayVal);
                const barPos = Number.isNaN(parsed) ? 0 : parsed;
                const reason = asset.recommendationReason ?? `Target ${rec}% to align with risk profile.`;

                return (
                    <div key={asset.symbol} style={{ marginBottom: '14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', marginBottom: '4px', flexWrap: 'wrap', gap: '6px' }}>
                            <span style={{ fontWeight: 'bold' }}>{asset.symbol} {asset.category && <span style={{ opacity: 0.5, fontWeight: 400 }}>({asset.category})</span>}</span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ opacity: 0.7 }}>Current: {asset.weight}%</span>
                                <span title={reason} style={{ cursor: 'help', textDecoration: 'underline dotted', padding: '1px 4px', borderRadius: '4px', background: isDark ? 'rgba(59,130,246,0.2)' : 'rgba(59,130,246,0.12)' }}>
                                    Rec: {rec}% ℹ️
                                </span>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <span style={{ opacity: 0.7 }}>Target:</span>
                                    <input type="text" inputMode="numeric" value={displayVal}
                                        onChange={e => { const v = e.target.value; if (v === '' || /^\d+$/.test(v)) setEditingTargets((p: Record<string, string>) => ({ ...p, [asset.symbol]: v })); }}
                                        style={{ width: '52px', padding: '4px 6px', borderRadius: '5px', border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, background: isDark ? '#0f172a' : '#fff', color: isDark ? '#f1f5f9' : '#1e293b', fontSize: '12px', textAlign: 'center' }} />
                                    <span>%</span>
                                </label>
                            </div>
                        </div>
                        <div style={{ height: '8px', backgroundColor: isDark ? '#334155' : '#e2e8f0', borderRadius: '4px', position: 'relative' }}>
                            <div style={{ position: 'absolute', height: '100%', width: `${Math.min(asset.weight, 100)}%`, backgroundColor: '#3b82f6', borderRadius: '4px' }} />
                            <div title={reason} style={{ position: 'absolute', height: '12px', width: '2px', backgroundColor: '#ef4444', left: `${Math.min(barPos, 100)}%`, top: '-2px', cursor: 'help' }} />
                        </div>
                    </div>
                );
            })}

            {/* Validation result (only shown after clicking Validate) */}
            {validationMsg && (
                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', backgroundColor: isDark ? '#451a1a' : '#fef2f2', border: `1px solid ${isDark ? '#7f1d1d' : '#fecaca'}`, color: isDark ? '#fca5a5' : '#b91c1c', whiteSpace: 'pre-line' }}>
                    <strong>Validation failed:</strong>
                    <div style={{ marginTop: '4px' }}>{validationMsg}</div>
                </div>
            )}

            {validated && (
                <div style={{ marginTop: '10px', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', backgroundColor: isDark ? '#1e293b' : '#f0fdf4', border: `1px solid ${isDark ? '#334155' : '#bbf7d0'}`, color: isDark ? '#86efac' : '#166534' }}>
                    <strong>✅ Allocation validated — ready to simulate</strong>
                </div>
            )}

            {deviationWarnings.length > 0 && (
                <div style={{ marginTop: '8px', padding: '10px 12px', borderRadius: '8px', fontSize: '12px', backgroundColor: isDark ? '#422006' : '#fffbeb', border: `1px solid ${isDark ? '#78350f' : '#fde68a'}`, color: isDark ? '#fcd34d' : '#92400e' }}>
                    <strong>⚠️ Deviation from policy</strong>
                    <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>{deviationWarnings.map((d, i) => <li key={i} style={{ marginBottom: '3px' }}><strong>{d.symbol}</strong>: {d.reason}</li>)}</ul>
                    <div style={{ marginTop: '6px', fontWeight: 600 }}>Your choice is final.</div>
                </div>
            )}

            {Object.keys(editingTargets).length > 0 && (
                <button type="button" onClick={() => { setAdjustedTargets({}); setEditingTargets({}); setValidated(false); setValidationMsg(null); setDeviationWarnings([]); }}
                    style={{ marginTop: '8px', fontSize: '11px', padding: '4px 10px', borderRadius: '6px', border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, background: 'transparent', color: isDark ? '#94a3b8' : '#64748b', cursor: 'pointer' }}>
                    Reset to recommended
                </button>
            )}

            {/* Single button: Validate → then Simulate */}
            <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'flex-end' }}>
                <button
                    onClick={handleButtonClick}
                    disabled={rebalanceLoading}
                    style={{ padding: '10px 20px', backgroundColor: rebalanceLoading ? '#6b7280' : validated ? '#16a34a' : '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', cursor: rebalanceLoading ? 'wait' : 'pointer', fontWeight: 'bold', transition: 'background-color 0.2s', fontSize: '13px' }}>
                    {rebalanceLoading ? '⏳ Simulating…' : validated ? '📊 Simulate Rebalance' : '✓ Validate Allocation'}
                </button>
            </div>

            {rebalanceData && <RebalancePanel rebal={rebalanceData} isDark={isDark} currency={currency} nested />}
        </div>
    );
}

// ═══════════════════════════════════════════════════════
//  RESEARCH PANEL — MongoDB Vector Search results
// ═══════════════════════════════════════════════════════
function ResearchPanel({ data, isDark, callTool }: { data: ResearchOutput; isDark: boolean; callTool: (tool: string, input: any) => Promise<any> }) {
    const [researchQuery, setResearchQuery] = useState(data.query || '');
    const [results, setResults] = useState<ResearchItem[]>(data.researchResults);
    const [searching, setSearching] = useState(false);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [meta, setMeta] = useState({ totalDocsScanned: data.totalDocsScanned, embeddingDim: data.embeddingDim, searchMethod: data.searchMethod });
    const [categoryFilter, setCategoryFilter] = useState('');
    const [insight, setInsight] = useState<string | null>(data.portfolioInsight || null);
    const [source, setSource] = useState<{ type: string; note: string }>({ type: data.searchSource || 'research', note: data.sourceNote || '' });

    const runResearch = useCallback(async () => {
        setSearching(true);
        try {
            const r = await callTool(TOOL, { 'Action': ACT.RESEARCH, query: researchQuery.trim() || '' });
            const parsed = parseToolResult<ResearchOutput>(r);
            if (parsed && Array.isArray(parsed.researchResults)) {
                setResults(parsed.researchResults);
                setMeta({ totalDocsScanned: parsed.totalDocsScanned, embeddingDim: parsed.embeddingDim, searchMethod: parsed.searchMethod });
                setInsight(parsed.portfolioInsight || null);
                setSource({ type: parsed.searchSource || 'research', note: parsed.sourceNote || '' });
            }
        } catch (e: any) { console.error('[Widget] Smart Research failed:', e); setResults([]); setInsight(null); }
        finally { setSearching(false); }
    }, [researchQuery, callTool]);

    const CATEGORY_COLORS: Record<string, { bg: string; fg: string; darkBg: string; darkFg: string }> = {
        market_outlook: { bg: '#eff6ff', fg: '#1e40af', darkBg: '#1e3a5f', darkFg: '#93c5fd' },
        sector_analysis: { bg: '#f0fdf4', fg: '#166534', darkBg: '#14532d', darkFg: '#86efac' },
        strategy: { bg: '#fefce8', fg: '#854d0e', darkBg: '#422006', darkFg: '#fcd34d' },
        risk_advisory: { bg: '#fef2f2', fg: '#991b1b', darkBg: '#451a1a', darkFg: '#fca5a5' }
    };

    const CATEGORY_LABELS: Record<string, string> = {
        market_outlook: 'Market Outlook',
        sector_analysis: 'Sector Analysis',
        strategy: 'Strategy',
        risk_advisory: 'Risk Advisory'
    };

    const filtered = categoryFilter ? results.filter(r => r.category === categoryFilter) : results;

    const categories = Array.from(new Set(results.map(r => r.category)));

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                <span style={{ fontSize: '22px' }}>🔬</span>
                <h2 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0 }}>Smart Investment Research</h2>
                <span style={{ fontSize: '11px', opacity: 0.5, marginLeft: 'auto', fontFamily: 'monospace' }}>MongoDB Vector Search</span>
            </div>
            <p style={{ fontSize: '12px', opacity: 0.7, marginBottom: '14px', lineHeight: 1.5 }}>
                Ask any investment question in natural language. Results are ranked by <strong>semantic similarity</strong> using vector embeddings stored in MongoDB.
            </p>

            {/* Search bar */}
            <div style={{ marginBottom: '14px', display: 'flex', gap: '10px', alignItems: 'center' }}>
                <div style={{ flex: 1, position: 'relative' }}>
                    <input type="text" placeholder="e.g. How to protect against inflation? / Technology stocks outlook / Dividend income strategies"
                        value={researchQuery} onChange={e => setResearchQuery(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && runResearch()}
                        style={{ width: '100%', padding: '12px 14px 12px 38px', borderRadius: '8px', border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, background: isDark ? '#1e293b' : '#fff', color: isDark ? '#f1f5f9' : '#1e293b', fontSize: '14px', boxSizing: 'border-box' }} />
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', fontSize: '15px', opacity: 0.5, pointerEvents: 'none' }}>🧠</span>
                </div>
                <button type="button" onClick={runResearch} disabled={searching}
                    style={{ padding: '12px 20px', borderRadius: '8px', border: 'none', background: '#7c3aed', color: '#fff', fontWeight: 600, cursor: searching ? 'wait' : 'pointer', fontSize: '13px', whiteSpace: 'nowrap' }}>
                    {searching ? 'Searching…' : '🔍 Vector Search'}
                </button>
            </div>

            {/* Category filter chips */}
            {categories.length > 1 && (
                <div style={{ marginBottom: '14px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, opacity: 0.7 }}>Filter:</span>
                    <button type="button" onClick={() => setCategoryFilter('')}
                        style={{ padding: '4px 10px', fontSize: '11px', borderRadius: '14px', border: `1px solid ${!categoryFilter ? '#7c3aed' : (isDark ? '#475569' : '#94a3b8')}`, background: !categoryFilter ? (isDark ? '#4c1d95' : '#ede9fe') : 'transparent', color: isDark ? '#e2e8f0' : '#334155', cursor: 'pointer' }}>
                        All ({results.length})
                    </button>
                    {categories.map(cat => {
                        const count = results.filter(r => r.category === cat).length;
                        return (
                            <button key={cat} type="button" onClick={() => setCategoryFilter(categoryFilter === cat ? '' : cat)}
                                style={{ padding: '4px 10px', fontSize: '11px', borderRadius: '14px', border: `1px solid ${categoryFilter === cat ? '#7c3aed' : (isDark ? '#475569' : '#94a3b8')}`, background: categoryFilter === cat ? (isDark ? '#4c1d95' : '#ede9fe') : 'transparent', color: isDark ? '#e2e8f0' : '#334155', cursor: 'pointer' }}>
                                {CATEGORY_LABELS[cat] || cat} ({count})
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Meta info */}
            <div style={{ marginBottom: '16px', padding: '8px 12px', borderRadius: '8px', background: isDark ? '#1e293b' : '#f8fafc', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`, display: 'flex', gap: '20px', flexWrap: 'wrap', fontSize: '11px', opacity: 0.7 }}>
                <span>📊 {meta.totalDocsScanned} docs scanned</span>
                <span>📐 {meta.embeddingDim}-dim embeddings</span>
                <span>⚡ {meta.searchMethod}</span>
                <span>🎯 {filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>
            </div>

            {/* Portfolio Insight — Primary answer from database */}
            {insight && (
                <div style={{ marginBottom: '16px', padding: '18px 20px', borderRadius: '12px', background: isDark ? '#1a2332' : '#f0f9ff', border: `1px solid ${isDark ? '#1e40af' : '#bfdbfe'}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <span style={{ fontSize: '18px' }}>💼</span>
                        <span style={{ fontSize: '15px', fontWeight: 700, color: isDark ? '#93c5fd' : '#1e40af' }}>Portfolio Insight</span>
                        <span style={{ marginLeft: 'auto', fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', padding: '3px 8px', borderRadius: '6px', background: isDark ? '#14532d' : '#dcfce7', color: isDark ? '#86efac' : '#166534' }}>from database</span>
                    </div>
                    {source.note && <div style={{ fontSize: '11px', opacity: 0.6, marginBottom: '10px' }}>{source.note}</div>}
                    <pre style={{ margin: 0, fontSize: '13px', lineHeight: 1.7, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'system-ui, -apple-system, sans-serif', color: isDark ? '#e2e8f0' : '#1e293b', opacity: 0.9 }}>
                        {insight}
                    </pre>
                </div>
            )}

            {/* Divider when both portfolio insight and research results exist */}
            {insight && filtered.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: '18px 0 14px' }}>
                    <div style={{ flex: 1, height: '1px', background: isDark ? '#334155' : '#e2e8f0' }} />
                    <span style={{ fontSize: '12px', fontWeight: 600, opacity: 0.5, whiteSpace: 'nowrap' }}>📚 Related Research Articles</span>
                    <div style={{ flex: 1, height: '1px', background: isDark ? '#334155' : '#e2e8f0' }} />
                </div>
            )}

            {/* Results */}
            {filtered.length === 0 && !insight && (
                <div style={{ textAlign: 'center', padding: '30px', opacity: 0.6 }}>
                    <div style={{ fontSize: '32px', marginBottom: '8px' }}>🔍</div>
                    <div style={{ fontSize: '14px' }}>No matching research found. Try a different query.</div>
                </div>
            )}

            {filtered.map((item, idx) => {
                const catStyle = CATEGORY_COLORS[item.category] || CATEGORY_COLORS.strategy;
                const simPct = Math.round(item.similarity * 100);
                const isExpanded = expandedId === item.researchId;
                const simColor = simPct >= 70 ? '#16a34a' : simPct >= 40 ? '#ca8a04' : '#6b7280';

                return (
                    <div key={item.researchId}
                        style={{ marginBottom: '12px', borderRadius: '12px', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`, background: isDark ? '#1e293b' : '#fff', overflow: 'hidden', transition: 'box-shadow 0.2s' }}
                        onMouseEnter={e => e.currentTarget.style.boxShadow = `0 4px 12px ${isDark ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.08)'}`}
                        onMouseLeave={e => e.currentTarget.style.boxShadow = 'none'}>

                        {/* Header */}
                        <div style={{ padding: '14px 16px', cursor: 'pointer' }} onClick={() => setExpandedId(isExpanded ? null : item.researchId)}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '8px' }}>
                                <div style={{ flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                                        <span style={{ fontSize: '12px', fontWeight: 600, opacity: 0.4 }}>#{idx + 1}</span>
                                        <span style={{ padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', backgroundColor: isDark ? catStyle.darkBg : catStyle.bg, color: isDark ? catStyle.darkFg : catStyle.fg }}>
                                            {CATEGORY_LABELS[item.category] || item.category}
                                        </span>
                                        {item.riskProfiles.map(rp => (
                                            <span key={rp} style={{ padding: '1px 6px', borderRadius: '8px', fontSize: '9px', fontWeight: 600, border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`, opacity: 0.7 }}>{rp}</span>
                                        ))}
                                    </div>
                                    <h3 style={{ fontSize: '15px', fontWeight: 'bold', margin: '0 0 4px', lineHeight: 1.3 }}>{item.title}</h3>
                                    <p style={{ fontSize: '12px', margin: 0, opacity: 0.75, lineHeight: 1.5 }}>{item.summary}</p>
                                </div>

                                {/* Similarity gauge */}
                                <div style={{ textAlign: 'center', minWidth: '60px', flexShrink: 0 }}>
                                    <div style={{ width: '50px', height: '50px', borderRadius: '50%', border: `3px solid ${simColor}`, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 4px' }}>
                                        <span style={{ fontSize: '14px', fontWeight: 'bold', color: simColor }}>{simPct}%</span>
                                    </div>
                                    <div style={{ fontSize: '9px', opacity: 0.5, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Match</div>
                                </div>
                            </div>

                            {/* Tags */}
                            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                {item.tags.slice(0, 6).map(tag => (
                                    <span key={tag} style={{ padding: '2px 7px', borderRadius: '6px', fontSize: '10px', background: isDark ? '#0f172a' : '#f1f5f9', color: isDark ? '#94a3b8' : '#64748b' }}>
                                        {tag}
                                    </span>
                                ))}
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
                                <span style={{ fontSize: '11px', opacity: 0.5 }}>
                                    By {item.author} · {new Date(item.publishedDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                                </span>
                                <span style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                                    {isExpanded ? '▲ Collapse' : '▼ Read more'}
                                </span>
                            </div>
                        </div>

                        {/* Expanded content */}
                        {isExpanded && (
                            <div style={{ padding: '0 16px 16px', borderTop: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                                <div style={{ marginTop: '14px', fontSize: '13px', lineHeight: 1.75, opacity: 0.9, whiteSpace: 'pre-wrap' }}>
                                    {item.content}
                                </div>
                                <div style={{ marginTop: '12px', padding: '8px 12px', borderRadius: '8px', background: isDark ? '#0f172a' : '#f8fafc', fontSize: '11px', display: 'flex', gap: '16px', flexWrap: 'wrap', opacity: 0.6 }}>
                                    <span>ID: {item.researchId}</span>
                                    <span>Similarity: {item.similarity.toFixed(4)}</span>
                                    <span>Profiles: {item.riskProfiles.join(', ')}</span>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

// ═══════════════════════════════════════════════════════
//  HELP OVERLAY — absolutely positioned, zero layout impact
// ═══════════════════════════════════════════════════════
function HelpOverlay({ isDark }: { isDark: boolean }) {
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<'business' | 'technical'>('business');

    useEffect(() => {
        if (!open) return;
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [open]);

    const bg = isDark ? '#1e293b' : '#ffffff';
    const cardBg = isDark ? '#0f172a' : '#f8fafc';
    const border = isDark ? '#334155' : '#e2e8f0';
    const muted = isDark ? '#94a3b8' : '#64748b';
    const accent = '#7c3aed';

    const Section = ({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) => (
        <div style={{ marginBottom: '18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <span style={{ fontSize: '16px' }}>{icon}</span>
                <h4 style={{ fontSize: '14px', fontWeight: 700, margin: 0 }}>{title}</h4>
            </div>
            <div style={{ fontSize: '12.5px', lineHeight: 1.7, color: isDark ? '#cbd5e1' : '#475569' }}>{children}</div>
        </div>
    );

    const Badge = ({ color, children }: { color: string; children: React.ReactNode }) => (
        <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, letterSpacing: '0.3px', background: color + '22', color, marginRight: '4px', marginBottom: '3px' }}>{children}</span>
    );

    const Step = ({ num, title, desc }: { num: number; title: string; desc: string }) => (
        <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
            <div style={{ width: '26px', height: '26px', borderRadius: '50%', background: `linear-gradient(135deg, ${accent}, #a855f7)`, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700, flexShrink: 0 }}>{num}</div>
            <div>
                <div style={{ fontWeight: 600, fontSize: '12.5px', marginBottom: '2px' }}>{title}</div>
                <div style={{ fontSize: '11.5px', opacity: 0.75, lineHeight: 1.5 }}>{desc}</div>
            </div>
        </div>
    );

    const TechItem = ({ label, desc }: { label: string; desc: string }) => (
        <div style={{ padding: '8px 12px', borderRadius: '8px', background: cardBg, border: `1px solid ${border}`, marginBottom: '6px' }}>
            <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '2px' }}>{label}</div>
            <div style={{ fontSize: '11px', opacity: 0.7, lineHeight: 1.5 }}>{desc}</div>
        </div>
    );

    return (
        <>
            {/* Floating guide pill — absolutely positioned, no layout impact */}
            <button type="button" onClick={() => setOpen(true)}
                style={{
                    position: 'absolute', top: '6px', right: '6px', zIndex: 40,
                    display: 'flex', alignItems: 'center', gap: '4px',
                    padding: '4px 10px', borderRadius: '14px', border: 'none',
                    background: `linear-gradient(135deg, ${accent}, #a855f7)`,
                    color: 'white', fontSize: '10px', fontWeight: 700,
                    cursor: 'pointer', opacity: 0.85, transition: 'opacity 0.2s',
                    boxShadow: '0 2px 8px rgba(124,58,237,0.25)'
                }}
                onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
                onMouseLeave={e => (e.currentTarget.style.opacity = '0.85')}>
                📖 Guide
            </button>

            {/* Modal overlay */}
            {open && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
                    onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
                    <div style={{ width: '92%', maxWidth: '680px', maxHeight: '85vh', borderRadius: '16px', background: bg, border: `1px solid ${border}`, boxShadow: '0 20px 60px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

                        {/* Header */}
                        <div style={{ padding: '18px 24px 0', borderBottom: `1px solid ${border}`, flexShrink: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span style={{ fontSize: '24px' }}>💎</span>
                                    <div>
                                        <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0 }}>Wealth Portfolio Manager</h2>
                                        <div style={{ fontSize: '11px', color: muted, marginTop: '2px' }}>Built with NitroStack + MongoDB</div>
                                    </div>
                                </div>
                                <button type="button" onClick={() => setOpen(false)}
                                    style={{ width: '32px', height: '32px', borderRadius: '8px', border: `1px solid ${border}`, background: 'transparent', color: muted, fontSize: '16px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    ✕
                                </button>
                            </div>

                            {/* Tabs */}
                            <div style={{ display: 'flex', gap: '0' }}>
                                {(['business', 'technical'] as const).map(t => (
                                    <button key={t} type="button" onClick={() => setTab(t)}
                                        style={{ padding: '10px 20px', fontSize: '13px', fontWeight: tab === t ? 700 : 500, border: 'none', borderBottom: tab === t ? `3px solid ${accent}` : '3px solid transparent', background: 'transparent', color: tab === t ? (isDark ? '#f1f5f9' : '#1e293b') : muted, cursor: 'pointer', transition: 'all 0.2s' }}>
                                        {t === 'business' ? '📊 Business Value' : '⚙️ Technical Features'}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Content */}
                        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1 }}>

                            {tab === 'business' && (
                                <>
                                    <Section icon="🎯" title="What This Module Delivers">
                                        A production-grade <strong>Wealth Management platform</strong> for High-Net-Worth Individual (HNI) portfolio management.
                                        Relationship managers and clients get a single pane of glass covering portfolio health monitoring,
                                        policy-governed rebalancing, trade execution, and AI-powered investment research — all driven by real-time
                                        data in MongoDB and surfaced through interactive widgets.
                                    </Section>

                                    <Section icon="🔄" title="Recommended Workflow">
                                        <div style={{ marginTop: '4px' }}>
                                            <Step num={1} title="List Customers" desc="Browse the full HNI client book. Search by name, filter by risk profile or currency. Get a dashboard overview of every portfolio at a glance — health score, AUM, asset count, last rebalance date." />
                                            <Step num={2} title="Health Analysis" desc="Drill into a specific client. See current vs. target allocation for each asset, drift status, and AI-generated recommendations governed by organizational rules (concentration caps, category bounds, rebalance thresholds)." />
                                            <Step num={3} title="Simulate Rebalance" desc="Adjust target allocations manually if desired, validate that they sum to 100%, then simulate. The engine calculates optimal trades (buy/sell quantities, value to move, projected health-score improvement) — all within policy guardrails." />
                                            <Step num={4} title="Execute Rebalance" desc="When the proposal looks right, execute. Trades are filled, an event is emitted, and the portfolio is updated. Full audit trail." />
                                            <Step num={5} title="Smart Research" desc="Ask any investment question in natural language. MongoDB vector search finds the most semantically relevant research notes, ranked by cosine similarity — from inflation strategies to sector outlooks to retirement planning." />
                                        </div>
                                    </Section>

                                    <Section icon="💡" title="Business Differentiators">
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
                                            <Badge color="#16a34a">Policy-Governed AI</Badge>
                                            <Badge color="#2563eb">Multi-Currency</Badge>
                                            <Badge color="#9333ea">Vector Search</Badge>
                                            <Badge color="#dc2626">Risk Profiling</Badge>
                                            <Badge color="#ca8a04">Full-Text Search</Badge>
                                            <Badge color="#0891b2">Real-Time Widgets</Badge>
                                        </div>
                                        <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                                            <li style={{ marginBottom: '4px' }}>Governing rules stored in MongoDB enforce organizational policies — no hard-coded logic</li>
                                            <li style={{ marginBottom: '4px' }}>Supports conservative, balanced, and aggressive risk profiles with different category bounds</li>
                                            <li style={{ marginBottom: '4px' }}>Client-side validation with policy deviation warnings — but the customer's choice is always final</li>
                                            <li style={{ marginBottom: '4px' }}>Natural-language research search using vector embeddings — no keyword guessing required</li>
                                            <li>Multi-currency support (USD, INR, GBP) with localized formatting</li>
                                        </ul>
                                    </Section>
                                </>
                            )}

                            {tab === 'technical' && (
                                <>
                                    <Section icon="🚀" title="NitroStack Framework Features">
                                        <div style={{ marginTop: '4px' }}>
                                            <TechItem label="@Tool Decorator" desc="Single decorator to register MCP-compliant tools with JSON Schema auto-generated from Zod definitions." />
                                            <TechItem label="@Widget Integration" desc="Next.js widget rendered in Studio's right panel. Receives tool output, calls tools interactively via useWidgetSDK()." />
                                            <TechItem label="@Injectable + Dependency Injection" desc="Service classes auto-wired by NitroStack's DI container. DatabaseService injected into WealthManagementService seamlessly." />
                                            <TechItem label="@UseGuards / @UseFilters / @UsePipes" desc="Layered middleware: WealthExecuteGuard for authorization, WealthExceptionFilter for error handling, ClientIdValidationPipe for input sanitization." />
                                            <TechItem label="@Cache (TTL-based)" desc="Transparent response caching with composite cache keys (action + clientId + query). 300s TTL reduces DB load." />
                                            <TechItem label="@RateLimit" desc="Configurable rate limiting (60 requests / 5 min) to protect backend resources from abuse." />
                                            <TechItem label="emitEvent()" desc="Event-driven architecture: trade.executed events emitted on rebalance execution for downstream consumers." />
                                            <TechItem label="z.passthrough() Schema" desc="Zod schema exposes only action + clientId + query to Studio UI; internal fields (searchText, riskProfile, etc.) pass through invisibly for widget use." />
                                        </div>
                                    </Section>

                                    <Section icon="🍃" title="MongoDB Features Demonstrated">
                                        <div style={{ marginTop: '4px' }}>
                                            <TechItem label="Schema Validation ($jsonSchema)" desc="Enforced document structure on portfolios and investment_research collections. Guarantees data quality at the database layer." />
                                            <TechItem label="Full-Text Search ($text)" desc="Text index on clientName + clientId. Supports relevance scoring ($meta: textScore), automatic stemming, and stop-word removal." />
                                            <TechItem label="Synonym Expansion" desc="Custom search_synonyms collection expands queries ('agg' → 'aggressive', 'tech' → 'technology'). Improves recall without Atlas Search." />
                                            <TechItem label="Faceted Search ($facet)" desc="Aggregation pipeline computes filter counts (by riskProfile, currency) in a single query. Powers the filter chips in the dashboard." />
                                            <TechItem label="Regex Fallback" desc="When $text yields zero results, automatic case-insensitive $regex fallback enables partial matching ('Rahu' → 'Rahul Bharti')." />
                                            <TechItem label="Vector Embeddings + Cosine Similarity" desc="40-dimensional vectors stored per research document. Query embedding generated at runtime, cosine similarity computed for semantic ranking. Ready for Atlas $vectorSearch upgrade." />
                                            <TechItem label="Aggregation Pipelines" desc="Used throughout: $match, $addFields, $project, $sort, $limit, $group, $facet — demonstrating MongoDB's analytical query capabilities." />
                                            <TechItem label="Compound Indexes" desc="Text indexes, category indexes, and riskProfile indexes for efficient query execution across collections." />
                                        </div>
                                    </Section>

                                    <Section icon="🏗️" title="Architecture Highlights">
                                        <div style={{ padding: '12px', borderRadius: '10px', background: cardBg, border: `1px solid ${border}`, fontSize: '11.5px', lineHeight: 1.7 }}>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                                <div><strong>Protocol:</strong> MCP over STDIO</div>
                                                <div><strong>Language:</strong> TypeScript (ESM)</div>
                                                <div><strong>Backend:</strong> NitroStack Core</div>
                                                <div><strong>Frontend:</strong> Next.js 14 Widget</div>
                                                <div><strong>Database:</strong> MongoDB 7</div>
                                                <div><strong>Validation:</strong> Zod Schemas</div>
                                                <div><strong>Embeddings:</strong> Local (40-dim)</div>
                                                <div><strong>Container:</strong> Docker / Colima</div>
                                            </div>
                                            <div style={{ marginTop: '10px', padding: '8px 10px', borderRadius: '6px', background: accent + '15', fontSize: '11px', color: isDark ? '#c4b5fd' : '#6d28d9' }}>
                                                <strong>Upgrade Path:</strong> Replace local embeddings with OpenAI/Cohere and switch to Atlas <code style={{ background: accent + '20', padding: '1px 4px', borderRadius: '3px' }}>$vectorSearch</code> for production-scale semantic search with ANN indexing.
                                            </div>
                                        </div>
                                    </Section>
                                </>
                            )}
                        </div>

                        {/* Footer */}
                        <div style={{ padding: '12px 24px', borderTop: `1px solid ${border}`, background: cardBg, fontSize: '11px', color: muted, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                            <span>NitroStack Wealth Management v1.0</span>
                            <span style={{ opacity: 0.6 }}>Press Esc or click outside to close</span>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

// ═══════════════════════════════════════════
//  REBALANCE PANEL
// ═══════════════════════════════════════════
function RebalancePanel({ rebal, isDark, currency, nested }: { rebal: RebalanceResult; isDark: boolean; currency?: string; nested?: boolean }) {
    return (
        <div style={{ marginTop: nested ? '20px' : 0, padding: '16px', borderRadius: '12px', backgroundColor: isDark ? (nested ? '#0f172a' : '#1e293b') : '#f0fdf4', border: `1px solid ${isDark ? '#334155' : '#bbf7d0'}` }}>
            <h3 style={{ fontSize: '16px', fontWeight: 'bold', marginBottom: '6px' }}>📋 Rebalance Proposal</h3>
            <div style={{ fontSize: '12px', opacity: 0.6, marginBottom: '12px' }}>ID: {rebal.proposalId}</div>
            {rebal.trades.map((trade, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', marginBottom: '6px', borderRadius: '8px', backgroundColor: isDark ? '#1e293b' : '#ffffff', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                    <div>
                        <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold', backgroundColor: trade.action === 'buy' ? '#065f46' : '#991b1b', color: 'white', marginRight: '8px' }}>{trade.action.toUpperCase()}</span>
                        <strong>{trade.symbol}</strong>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '12px' }}>
                        <div>{trade.quantity} shares</div>
                        <div style={{ opacity: 0.6 }}>{trade.reason}</div>
                    </div>
                </div>
            ))}
            {rebal.summary && (
                <div style={{ marginTop: '8px', padding: '10px', borderRadius: '8px', backgroundColor: isDark ? '#0f172a' : '#eff6ff', fontSize: '13px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <span>💰 Value to Move: <strong>{currency ?? ''} {rebal.summary.totalValueToMove?.toLocaleString()}</strong></span>
                    <span>📈 Health Impact: <strong>+{rebal.summary.impactOnHealthScore} pts</strong></span>
                </div>
            )}
        </div>
    );
}
