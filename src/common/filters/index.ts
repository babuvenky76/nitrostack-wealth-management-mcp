/**
 * Common Exception Filters — Themed error responses for MCP tools
 *
 * Re-exports WealthExceptionFilter and custom errors (PortfolioNotFoundError,
 * InsufficientClearanceError, etc.) for consistent error handling in tools.
 */

export {
  WealthExceptionFilter,
  PortfolioNotFoundError,
  TradeExecutionError,
  DatabaseOfflineError,
  InsufficientClearanceError
} from './wealth-exception.filter.js';
