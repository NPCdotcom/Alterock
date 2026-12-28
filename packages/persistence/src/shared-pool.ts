import { Pool } from "pg";

const pools = new Map<string, Pool>();

const IDLE_MS = 60_000;
/** Longer than IDLE_MS, so the database only closes what a stopped instance left behind. */
const SERVER_IDLE_MS = 90_000;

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
    // While an app is replaced, old and new instances share the same limit.
    idleTimeoutMillis: IDLE_MS,
    options: `-c idle_session_timeout=${SERVER_IDLE_MS}`,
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

/** Gives every connection back when the process is about to stop. */
export async function closeSharedPools(): Promise<void> {
  const open = [...pools.values()];
  pools.clear();
  await Promise.allSettled(open.map((pool) => pool.end()));
}
