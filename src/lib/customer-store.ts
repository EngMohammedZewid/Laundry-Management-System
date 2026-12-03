import { and, ne, sql } from 'drizzle-orm';
import { customers } from '@/db/schema';
import { phoneMatchKey } from '@/lib/customer-validation';

/**
 * The stored phone reduced to its last 10 ASCII digits, so "0123 227 6554", "+201232276554"
 * and "٠١٢٣٢٢٧٦٥٥٤" all compare equal to "01232276554".
 */
const storedPhoneKey = sql<string>`right(regexp_replace(translate(coalesce(${customers.phone}, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'), 10)`;

/** Customers whose phone is the same number as `rawPhone`, however either was written. */
export async function findCustomersByPhone(executor: any, rawPhone: string, excludeId?: number) {
  const key = phoneMatchKey(rawPhone);
  if (key.length < 10) return [];

  const samePhone = sql`${storedPhoneKey} = ${key}`;
  return executor
    .select({ id: customers.id, name: customers.name, phone: customers.phone })
    .from(customers)
    .where(excludeId ? and(samePhone, ne(customers.id, excludeId)) : samePhone)
    .limit(5);
}

/**
 * Serializes create/update for one phone number until the transaction ends, so two
 * cashiers adding the same number at the same moment can't both pass the duplicate check.
 */
export async function lockPhoneNumber(tx: any, rawPhone: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`customer-phone:${phoneMatchKey(rawPhone)}`}))`);
}

/** Escapes LIKE wildcards so a search for "%" or "_" matches those characters literally. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}
