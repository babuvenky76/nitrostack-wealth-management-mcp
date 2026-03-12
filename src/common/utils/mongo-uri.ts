/**
 * MongoDB URI Resolver
 *
 * Resolves the MongoDB connection URI from environment variables.
 * Priority: MONGODB_ATLAS_URI (SRV) > MONGODB_URI (local/Docker).
 * Used by both DatabaseService and the seed script.
 */

const DEFAULT_LOCAL_URI = 'mongodb://127.0.0.1:27018/mcp_wealth';

export function getMongoUri(): string {
    const atlas = process.env.MONGODB_ATLAS_URI?.trim();
    if (atlas && atlas.length > 0) return atlas;
    return process.env.MONGODB_URI || DEFAULT_LOCAL_URI;
}
