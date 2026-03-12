/**
 * MongoDB Database Service (Wealth Management)
 *
 * Connection priority: MONGODB_ATLAS_URI (full SRV with user/password) when set,
 * otherwise MONGODB_URI for local or Docker MongoDB. Supports getCollection<T>()
 * for typed access. Connect must be called before getCollection.
 */

import { Injectable } from '@nitrostack/core';
import { MongoClient, Db, Collection, Document } from 'mongodb';
import { getMongoUri } from '../../common/utils/index.js';

@Injectable()
export class DatabaseService {
    private client: MongoClient | null = null;
    private db: Db | null = null;
    private readonly uri: string;

    constructor() {
        this.uri = getMongoUri();
    }

    async connect(): Promise<void> {
        if (this.client) return;

        const isAtlas = this.uri.includes('mongodb+srv://');
        const options = {
            serverSelectionTimeoutMS: parseInt(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || '10000'),
            connectTimeoutMS: parseInt(process.env.MONGODB_CONNECT_TIMEOUT_MS || '10000'),
            ...(isAtlas ? {} : { directConnection: true as const })
        };

        try {
            this.client = new MongoClient(this.uri, options);
            await this.client.connect();
            this.db = this.client.db();
        } catch (error) {
            this.client = null;
            const msg = error instanceof Error ? error.message : String(error);
            const stack = error instanceof Error ? error.stack : '';
            process.stderr.write(`[DatabaseService] MongoDB connection failed: ${msg}\n${stack}\n`);
            throw error;
        }
    }

    getCollection<T extends Document>(name: string): Collection<T> {
        if (!this.db) {
            throw new Error('Database not connected. Call connect() first.');
        }
        return this.db.collection<T>(name);
    }
}
