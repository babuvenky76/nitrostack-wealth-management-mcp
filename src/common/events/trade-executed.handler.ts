/**
 * Trade Executed Event Handler
 *
 * Listens for 'trade.executed' events emitted by wealth-management tools after
 * wealth_management (action: execute_rebalance). Demonstrates NitroStack event emission and @OnEvent handlers
 * for audit logging or downstream integrations.
 */

import { Injectable } from '@nitrostack/core';
import { OnEvent, registerEventHandlers } from '@nitrostack/core';

export interface TradeExecutedPayload {
  clientId: string;
  trades: Array< { symbol: string; action: string; quantity: number; reason: string }>;
  timestamp: string;
}

@Injectable()
export class TradeExecutedHandler {
  constructor() {
    registerEventHandlers(this as object & Record<string, unknown>);
  }

  @OnEvent('trade.executed')
  async handleTradeExecuted(payload: TradeExecutedPayload): Promise<void> {
    // Audit log: in production could write to DB or send to analytics
    const summary = `${payload.trades.length} trade(s) executed for client ${payload.clientId}`;
    process.stderr.write(`[AUDIT] trade.executed: ${summary} at ${payload.timestamp}\n`);
  }
}
