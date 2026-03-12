/**
 * Validation Pipes
 *
 * ValidationPipe: rejects null/undefined and non-object inputs. ClientIdValidationPipe:
 * validates object input and optional clientId format (must start with "client-").
 */

import { Pipe, PipeInterface, ArgumentMetadata } from '@nitrostack/core';

@Pipe()
export class ValidationPipe implements PipeInterface {
  transform(value: any, metadata?: ArgumentMetadata): any {
    if (value === null || value === undefined) {
      throw new Error('Input cannot be null or undefined');
    }

    if (typeof value !== 'object') {
      throw new Error('Input must be an object');
    }

    return value;
  }
}

/**
 * Client ID Validation Pipe
 * Validates BFSI client ID format
 */
@Pipe()
export class ClientIdValidationPipe implements PipeInterface {
  transform(value: any, metadata?: ArgumentMetadata): any {
    if (!value || typeof value !== 'object') {
      throw new Error('Input must be an object');
    }

    const clientId = value['Client ID'] || value.clientId || value.client_id;
    if (clientId) {
      if (!/^client-/.test(clientId)) {
        throw new Error(`Invalid client ID format: "${clientId}". Expected format: client-XXX.`);
      }
    }

    return value;
  }
}
