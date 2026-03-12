/**
 * Uppercase Pipe
 *
 * Transforms UPPERCASE_FIELDS (code, status, priority, type) to uppercase for
 * consistent tool input handling. Only affects string values in object inputs.
 */

import { Pipe, PipeInterface, ArgumentMetadata } from '@nitrostack/core';

const UPPERCASE_FIELDS = ['code', 'status', 'priority', 'type'];

@Pipe()
export class UppercasePipe implements PipeInterface {
  transform(value: any, metadata?: ArgumentMetadata): any {
    if (!value || typeof value !== 'object') {
      return value;
    }

    const transformed: Record<string, any> = { ...value };
    
    for (const field of UPPERCASE_FIELDS) {
      if (transformed[field] && typeof transformed[field] === 'string') {
        transformed[field] = transformed[field].toUpperCase();
      }
    }

    return transformed;
  }
}
