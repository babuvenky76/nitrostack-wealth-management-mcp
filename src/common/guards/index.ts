/**
 * Common Guards — Role-based and OAuth access control
 *
 * Re-exports clearance-level guards (Analyst → Executive) and OAuth token
 * validation guards for protecting MCP tool endpoints.
 */

export {
  createClearanceGuard,
  AnalystClearanceGuard,
  AdvisorClearanceGuard,
  ManagerClearanceGuard,
  ExecutiveClearanceGuard
} from './clearance.guard.js';
export type { ClearanceLevel } from './clearance.guard.js';
export { OAuthGuard, createScopeGuard } from './oauth.guard.js';
