/** What PostgreSQL answers when someone else just made the same thing. */
const MADE_BY_ANOTHER = new Set([
  "23505", // unique_violation: also two CREATE TABLE at the same moment
  "42P07", // duplicate_table
  "42701", // duplicate_column
  "42710", // duplicate_object
  "40P01", // deadlock_detected
]);

const ATTEMPTS = 20;

/**
 * After a release several instances start at once, and each store applies its
 * migrations. A migration looks first and may run again, so whoever comes second
 * starts over and finds the work done. Holding a lock instead would need one more
 * connection per store, and there are few.
 */
export async function retryMigration<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const code = String((error as { code?: unknown } | null)?.code);
      if (attempt >= ATTEMPTS || !MADE_BY_ANOTHER.has(code)) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, 20 + Math.random() * 80),
      );
    }
  }
}
