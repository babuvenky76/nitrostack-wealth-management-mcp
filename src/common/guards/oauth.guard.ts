/**
 * OAuth Guard — OAuth 2.1 token validation for MCP tools
 *
 * Validates access tokens (introspection or JWT), audience binding (RFC 8707),
 * scope and expiration. Use with @UseGuards(OAuthGuard) on tools that require
 * authentication. Exports createScopeGuard for scope-based access.
 */

import { Guard, ExecutionContext, OAuthModule, OAuthTokenPayload } from '@nitrostack/core';

export class OAuthGuard implements Guard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const authHeader = context.metadata?.authorization as string;
    const metaToken = context.metadata?._oauth || context.metadata?.token;

    let token: string | null = null;

    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    } else if (metaToken) {
      token = metaToken as string;
    }

    if (!token) {
      throw new Error(
        'OAuth token required. Please authenticate in Studio (Auth → OAuth 2.1 tab) ' +
        'or provide token in Authorization header: "Bearer <token>"'
      );
    }

    const result = await OAuthModule.validateToken(token);

    if (!result.valid) {
      throw new Error(`OAuth token validation failed: ${result.error}`);
    }

    const payload = result.payload as OAuthTokenPayload;
    const scopes = this.extractScopes(payload);

    context.auth = {
      subject: payload.sub,
      scopes: scopes,
      clientId: payload.client_id,
      tokenPayload: payload,
    };

    return true;
  }

  private extractScopes(payload: OAuthTokenPayload): string[] {
    if (payload.scopes && Array.isArray(payload.scopes)) {
      return payload.scopes;
    }
    if (payload.scope && typeof payload.scope === 'string') {
      return payload.scope.split(' ').filter(s => s.length > 0);
    }
    return [];
  }
}

export function createScopeGuard(requiredScopes: string[]): new () => Guard {
  return class ScopeGuard implements Guard {
    async canActivate(context: ExecutionContext): Promise<boolean> {
      const userScopes = context.auth?.scopes || [];
      const missingScopes = requiredScopes.filter(scope => !userScopes.includes(scope));
      if (missingScopes.length > 0) {
        throw new Error(
          `Insufficient scope. Required: ${requiredScopes.join(', ')}. Missing: ${missingScopes.join(', ')}`
        );
      }
      return true;
    }
  };
}
