/**
 * System Health Check
 *
 * Monitors process-level metrics (heap usage, uptime, Node version) every 30s.
 * Returns 'degraded' when heap exceeds 90%. Provides quick diagnostics for
 * NitroStack Studio's health dashboard.
 */

import { HealthCheck, HealthCheckInterface, HealthCheckResult } from '@nitrostack/core';

@HealthCheck({ name: 'system', description: 'System resource check', interval: parseInt(process.env.HEALTH_SYSTEM_INTERVAL || '30') })
export class SystemHealthCheck implements HealthCheckInterface {
  private startTime = Date.now();

  async check(): Promise<HealthCheckResult> {
    const memoryUsage = process.memoryUsage();
    const memoryPercent = (memoryUsage.heapUsed / memoryUsage.heapTotal) * 100;
    const threshold = parseInt(process.env.HEALTH_MEMORY_THRESHOLD_PCT || '90');
    return {
      status: memoryPercent < threshold ? 'up' : 'degraded',
      message: memoryPercent < threshold ? 'System healthy' : 'High memory usage',
      details: { uptime: `${Math.floor((Date.now() - this.startTime) / 1000)}s`, pid: process.pid, nodeVersion: process.version }
    };
  }
}
