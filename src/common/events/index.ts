/**
 * Common Events — Event handlers for MCP tool lifecycle
 *
 * Re-exports event handlers that subscribe via @OnEvent to events emitted
 * by tools (e.g. emitEvent('trade.executed', payload)).
 */

export { TradeExecutedHandler } from './trade-executed.handler.js';
export type { TradeExecutedPayload } from './trade-executed.handler.js';
