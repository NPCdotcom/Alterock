import { Pool } from "pg";

const pools = new Map<string, Pool>();

/**
 * One pool per database for the whole process.
 * Opening a connection takes several round trips, so repositories share them and
 * keep them open while people read the screen (the driver default is 10 seconds).
 */
export function getSharedPool(databaseUrl: string): Pool {
  const existing = pools.get(databaseUrl);
  if (existing) {
    return existing;
  }
  const pool = new Pool({
    connectionString: databaseUrl,
    // Every running instance holds its own pool, and small databases allow few
    // connections in total, so background apps set a lower limit.
    max: Number(process.env.DATABASE_POOL_MAX) || 10,
    idleTimeoutMillis: 5 * 60_000,
    // Stops the network from silently dropping quiet connections.
    keepAlive: true,
    keepAliveInitialDelayMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });
  // Without a listener, a connection lost while idle would crash the process.
  pool.on("error", (error) => {
    console.error("idle database connection lost", error.message);
  });
  pools.set(databaseUrl, pool);
  return pool;
}
