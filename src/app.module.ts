/**
 * Application Root Module
 *
 * Wires together the Wealth Management feature module with system-level
 * providers (health checks, config). This is the entry point that
 * McpApplicationFactory boots from index.ts.
 */

import { McpApp, Module, ConfigModule } from '@nitrostack/core';
import { WealthManagementModule } from './modules/wealth-management/wealth-management.module.js';
import { SystemHealthCheck } from './health/system.health.js';
import { MongoHealthCheck } from './health/mongo.health.js';

@McpApp({
  module: AppModule,
  server: {
    name: process.env.MCP_SERVER_NAME || 'Wealth-Management-MCP',
    version: process.env.MCP_SERVER_VERSION || '1.0.0'
  },
  logging: { level: (process.env.LOG_LEVEL || 'info') as any }
})
@Module({
  name: 'app',
  description: 'Wealth Management MCP — portfolio health, rebalance, execute',
  imports: [ConfigModule.forRoot(), WealthManagementModule],
  providers: [SystemHealthCheck, MongoHealthCheck]
})
export class AppModule {}
