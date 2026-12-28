/**
 * Runs `create` once and shares the result. A failure is not kept: a database
 * that refuses connections for a moment would otherwise break this instance
 * until it is replaced.
 */
export function rememberSuccess<T>(create: () => Promise<T>): () => Promise<T> {
  let current: Promise<T> | null = null;
  return () => {
    current ??= create().catch((error: unknown) => {
      current = null;
      throw error;
    });
    return current;
  };
}
