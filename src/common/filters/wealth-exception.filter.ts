/**
 * Wealth Management Exception Filter
 *
 * Maps domain exceptions (PortfolioNotFoundError, TradeExecutionError,
 * InsufficientClearanceError, etc.) to structured JSON responses with code,
 * message, and suggestion. Generic fallback returns SYSTEM_ERROR.
 */

import { ExceptionFilter, ExceptionFilterInterface, ExecutionContext } from '@nitrostack/core';

// Custom error classes
export class PortfolioNotFoundError extends Error {
  constructor(clientId: string) {
    super(`Portfolio for client ${clientId} not found in database`);
    this.name = 'PortfolioNotFoundError';
  }
}

export class TradeExecutionError extends Error {
  constructor(message: string) {
    super(`Trade execution failed: ${message}`);
    this.name = 'TradeExecutionError';
  }
}

export class DatabaseOfflineError extends Error {
  constructor() {
    super('Wealth Management database is currently unreachable');
    this.name = 'DatabaseOfflineError';
  }
}

export class InsufficientClearanceError extends Error {
  constructor(requiredLevel: string) {
    super(`Insufficient clearance level. Required: ${requiredLevel}`);
    this.name = 'InsufficientClearanceError';
  }
}

@ExceptionFilter()
export class WealthExceptionFilter implements ExceptionFilterInterface {
  catch(exception: unknown, context: ExecutionContext): any {
    const timestamp = new Date().toISOString();
    const toolName = context.toolName || 'unknown';

    // Log the error
    const errorMessage = exception instanceof Error ? exception.message : String(exception);
    const errorStack = exception instanceof Error ? exception.stack : undefined;
    context.logger.error(`🚨 [WEALTH-ERROR] ${toolName}:`, {
      error: errorMessage,
      type: exception instanceof Error ? exception.name : 'UnknownError',
      stack: errorStack
    });
    process.stderr.write(`[ExceptionFilter] tool=${toolName} type=${exception instanceof Error ? exception.name : 'Unknown'} msg=${errorMessage}\n${errorStack || ''}\n`);

    // Handle specific error types
    if (exception instanceof PortfolioNotFoundError) {
      return {
        error: true,
        code: 'PORTFOLIO_NOT_FOUND',
        message: exception.message,
        suggestion: 'Verify the client ID or check DB health.',
        timestamp
      };
    }

    if (exception instanceof TradeExecutionError) {
      return {
        error: true,
        code: 'TRADE_FAILED',
        message: exception.message,
        suggestion: 'Verify account balance and symbol validity.',
        timestamp
      };
    }

    if (exception instanceof DatabaseOfflineError) {
      return {
        error: true,
        code: 'DB_OFFLINE',
        message: exception.message,
        suggestion: 'Check MONGODB_URI and ensure service is running.',
        timestamp
      };
    }

    if (exception instanceof InsufficientClearanceError) {
      return {
        error: true,
        code: 'INSUFFICIENT_CLEARANCE',
        message: exception.message,
        suggestion: 'Portfolio rebalancing requires Manager or Executive clearance.',
        timestamp
      };
    }

    // Generic error handling
    return {
      error: true,
      code: 'SYSTEM_ERROR',
      message: exception instanceof Error ? exception.message : 'An unexpected error occurred',
      details: 'Please retry or contact IT support if this persists.',
      timestamp
    };
  }
}
