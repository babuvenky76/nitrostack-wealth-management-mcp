/**
 * Execute Rebalance Guard
 *
 * Selectively enforces ManagerClearanceGuard only when the user picks
 * "Execute Rebalance" from the action dropdown. All other actions
 * (List Customers, Health Analysis, Simulate, Smart Research) pass through.
 */

import { Guard, ExecutionContext } from '@nitrostack/core';
import { ManagerClearanceGuard } from '../../common/guards/index.js';

const managerGuard = new ManagerClearanceGuard();

export class WealthExecuteGuard implements Guard {
    async canActivate(context: ExecutionContext): Promise<boolean> {
        const input = (context as any).input ?? (context as any).body ?? (context as any).args?.[0];
        const action = input?.['Action'] || input?.action;
        const resolved = action?.split('\u2014')[0]?.trim().toLowerCase().replace(/\s+/g, '_') || action;
        if (resolved === 'execute_rebalance') {
            return managerGuard.canActivate(context);
        }
        return true;
    }
}
