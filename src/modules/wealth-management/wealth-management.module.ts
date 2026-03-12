/**
 * Wealth Management Module
 *
 * NitroStack feature module that bundles all wealth management capabilities:
 *   - Tools:      WealthManagementTools (single consolidated tool with 5 actions)
 *   - Resources:  Investment policy & market outlook (read-only data)
 *   - Prompts:    AI prompt templates for client communication
 *   - Providers:  WealthManagementService, DatabaseService, TradeExecutedHandler
 */

import { Module } from '@nitrostack/core';
import { WealthManagementTools } from './wealth-management.tools.js';
import { WealthManagementResources } from './wealth-management.resources.js';
import { WealthManagementPrompts } from './wealth-management.prompts.js';
import { WealthManagementService } from './wealth-management.service.js';
import { DatabaseService } from './database.service.js';
import { TradeExecutedHandler } from '../../common/events/index.js';

@Module({
    name: 'wealth-management',
    description: 'AI Portfolio Rebalancer & Wealth Intelligence for Relationship Managers',
    controllers: [
        WealthManagementTools,
        WealthManagementResources,
        WealthManagementPrompts
    ],
    providers: [
        WealthManagementService,
        DatabaseService,
        TradeExecutedHandler
    ]
})
export class WealthManagementModule { }
