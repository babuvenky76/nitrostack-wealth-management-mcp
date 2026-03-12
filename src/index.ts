/**
 * Wealth Management MCP — Bootstrap
 *
 * Loads .env from project root. Logs all startup/runtime errors to stderr only
 * (stdout is reserved for MCP JSON-RPC). Also writes the first fatal error to
 * .mcp-bootstrap-error.log so you can inspect it after "Connection Failed / Broken pipe".
 */

import { format } from 'util';

// MCP uses stdout for JSON-RPC; any console.log from app or deps would break the connection.
const stderrLine = (msg: string) => process.stderr.write(msg + '\n');
console.log = (...a: unknown[]) => stderrLine(format(...a));
console.info = console.log;
console.warn = (...a: unknown[]) => stderrLine(format(...a));
console.debug = console.log;

import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { writeFileSync } from 'fs';
import { McpApplicationFactory } from '@nitrostack/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// Project root: one level up from dist/ or src/ so .env is found regardless of cwd
const projectRoot = join(__dirname, '..');
const envPath = join(projectRoot, '.env');
config({ path: envPath });

const BOOTSTRAP_ERROR_LOG = join(projectRoot, '.mcp-bootstrap-error.log');

function logFatal(message: string, err: unknown) {
  const stack = err instanceof Error ? err.stack : String(err);
  const ts = new Date().toISOString();
  const text = `[${ts}] ${message}\n${stack}\n`;
  process.stderr.write(text);
  try {
    writeFileSync(BOOTSTRAP_ERROR_LOG, `${new Date().toISOString()}\n${text}`, 'utf8');
  } catch (writeErr) {
    process.stderr.write(`[Wealth-MCP] Failed to write bootstrap error log: ${writeErr instanceof Error ? writeErr.message : writeErr}\n`);
  }
}

process.on('uncaughtException', (err) => {
  logFatal('[Wealth-MCP] Uncaught exception (server will exit):', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logFatal('[Wealth-MCP] Unhandled rejection (server may exit):', reason);
  process.exit(1);
});

async function bootstrap() {
  const server = await McpApplicationFactory.create(AppModule);
  await server.start();
}

// Defer AppModule import until after .env is loaded (avoids any eager side effects before config)
const { AppModule } = await import('./app.module.js');

bootstrap().catch((err) => {
  logFatal('[Wealth-MCP] Bootstrap failed:', err);
  process.exit(1);
});
