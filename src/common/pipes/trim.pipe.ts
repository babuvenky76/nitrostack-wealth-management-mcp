/**
 * Trim Pipe
 *
 * Recursively trims leading/trailing whitespace from string inputs; supports
 * nested objects and arrays. Used for normalizing tool arguments.
 */

import { Pipe, PipeInterface, ArgumentMetadata } from '@nitrostack/core';

@Pipe()
export class TrimPipe implements PipeInterface {
  transform(value: any, metadata?: ArgumentMetadata): any {
    return this.trimDeep(value);
  }

  private trimDeep(value: any): any {
    if (typeof value === 'string') {
      return value.trim();
    }

    if (Array.isArray(value)) {
      return value.map(item => this.trimDeep(item));
    }

    if (value && typeof value === 'object') {
      const trimmed: Record<string, any> = {};
      for (const [key, val] of Object.entries(value)) {
        trimmed[key] = this.trimDeep(val);
      }
      return trimmed;
    }

    return value;
  }
}
