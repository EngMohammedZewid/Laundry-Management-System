import { NextResponse } from 'next/server';
import type { AuthUser } from '@/lib/auth';
import { isManagerOrAbove } from '@/lib/auth';
import { CatalogError } from '@/lib/catalog';

/** Catalog changes (services, categories, items, prices) are for managers and admins. */
export function assertCatalogManager(user: AuthUser): void {
  if (!isManagerOrAbove(user)) {
    throw new CatalogError('FORBIDDEN', 403);
  }
}

export function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** True for a unique-constraint violation, however Drizzle wraps the driver error. */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

/** Turns a CatalogError into a JSON response in the request's language; null otherwise. */
export function catalogErrorResponse(error: unknown, locale: 'ar' | 'en') {
  if (error instanceof CatalogError) {
    return NextResponse.json(
      { error: error.messageFor(locale), code: error.code, ...(error.details ?? {}) },
      { status: error.status }
    );
  }
  return null;
}
