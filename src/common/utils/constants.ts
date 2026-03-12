/**
 * Shared Constants — Wealth Management Module
 *
 * Centralizes values referenced across multiple files (tools, service, widget).
 * Avoids duplication and ensures consistency.
 */

export const SEEDED_CLIENT_IDS = ['client-IND-001', 'client-US-001', 'client-TECH-001'] as const;

export const HEALTH_LABELS = {
    HEALTHY_THRESHOLD: 80,
    MODERATE_THRESHOLD: 60
} as const;
