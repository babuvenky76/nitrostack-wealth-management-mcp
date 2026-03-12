/**
 * MongoDB Health Check
 *
 * Periodic connectivity probe (every 15s) for the wealth management database.
 * Reports latency when up, error details when down. Registered as a provider
 * in AppModule so NitroStack exposes it in the health endpoint.
 */

import { HealthCheck, HealthCheckInterface, HealthCheckResult, Injectable } from '@nitrostack/core';
import { DatabaseService } from '../modules/wealth-management/database.service.js';

@Injectable({ deps: [DatabaseService] })
@HealthCheck({ name: 'mongodb', description: 'MongoDB (Wealth Management)', interval: parseInt(process.env.HEALTH_MONGO_INTERVAL || '15') })
export class MongoHealthCheck implements HealthCheckInterface {
  constructor(private mongo: DatabaseService) {}

  async check(): Promise<HealthCheckResult> {
    try {
      const start = Date.now();
      await this.mongo.connect();
      const duration = Date.now() - start;
      return {
        status: 'up',
        message: 'Connected to MongoDB',
        details: { latency: `${duration}ms`, connection: 'active' }
      };
    } catch (error: any) {
      process.stderr.write(`[HealthCheck] MongoDB probe failed: ${error.message}\n${error.stack || ''}\n`);
      return {
        status: 'down',
        message: 'MongoDB connection failed',
        details: { error: error.message, stack: process.env.NODE_ENV === 'development' ? error.stack : undefined }
      };
    }
  }
}
