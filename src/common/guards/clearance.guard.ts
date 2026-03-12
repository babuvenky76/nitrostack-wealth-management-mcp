/**
 * Clearance Level Guard
 *
 * Role-based access for BFSI tools. createClearanceGuard(level) returns a guard
 * that compares context.metadata.clearanceLevel against a hierarchy (visitor →
 * executive). Default for tests is 'manager'. Throws InsufficientClearanceError if
 * user level is below required.
 */

import { Guard, ExecutionContext } from '@nitrostack/core';
import { InsufficientClearanceError } from '../filters/index.js';

// Simulated clearance levels for BFSI
export type ClearanceLevel = 'visitor' | 'analyst' | 'advisor' | 'manager' | 'executive';

const CLEARANCE_HIERARCHY: Record<ClearanceLevel, number> = {
  visitor: 1,
  analyst: 2,
  advisor: 3,
  manager: 4,
  executive: 5
};

/**
 * Guard factory that creates a guard for a specific wealth management clearance level
 */
export function createClearanceGuard(requiredLevel: ClearanceLevel): new () => Guard {
  return class ClearanceGuard implements Guard {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      // Default to 'manager' for testing rebalancing tools, or 'visitor' for read-only
      const userClearance = (context.metadata?.clearanceLevel as ClearanceLevel) || (process.env.DEFAULT_CLEARANCE_LEVEL as ClearanceLevel) || 'manager';

      const userLevel = CLEARANCE_HIERARCHY[userClearance] || 0;
      const requiredLevelNum = CLEARANCE_HIERARCHY[requiredLevel] || 0;

      if (userLevel < requiredLevelNum) {
        throw new InsufficientClearanceError(requiredLevel);
      }

      context.logger.info(`🔐 [AUTH] Access Granted: ${userClearance} >= ${requiredLevel}`);
      return true;
    }
  };
}

// Pre-built guards for common wealth management roles
export const AnalystClearanceGuard = createClearanceGuard('analyst');
export const AdvisorClearanceGuard = createClearanceGuard('advisor');
export const ManagerClearanceGuard = createClearanceGuard('manager');
export const ExecutiveClearanceGuard = createClearanceGuard('executive');
