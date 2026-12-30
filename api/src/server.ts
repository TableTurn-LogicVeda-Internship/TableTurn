import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { Pool } from "pg";
import { createClient } from "redis";
import { rateLimit } from "express-rate-limit";

dotenv.config({ quiet: true });

export const app = express();

app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT) || 5000;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2000,
  query_timeout: 2000,
});

const healthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
});

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error);
});

export const redisClient = createClient({
  url: process.env.REDIS_URL,
});

redisClient.on("error", (error) => {
  console.error("Redis client error:", error);
});

async function checkPostgresHealth(
  dbPool: Pool,
  timeoutMs = 2000,
): Promise<void> {
  const client = await dbPool.connect();
  let settled = false;
  let timer: NodeJS.Timeout | undefined;

  const finish = (callback: () => void, releaseError?: Error) => {
    if (settled) {
      return;
    }
    settled = true;
    if (timer) {
      clearTimeout(timer);
    }
    if (typeof client.removeListener === "function") {
      client.removeListener("error", onClientError);
    }

    if (releaseError) {
      client.release(releaseError);
    } else {
      client.release();
    }

    callback();
  };

  const onClientError = (err: Error) => {
    finish(() => {}, err);
  };

  if (typeof client.once === "function") {
    client.once("error", onClientError);
  }

  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => {
        const timeoutError = new Error(
          `PostgreSQL health query timed out after ${timeoutMs}ms`,
        );
        finish(() => reject(timeoutError), timeoutError);
      }, timeoutMs);

      client
        .query("SELECT 1")
        .then(() => {
          finish(() => resolve());
        })
        .catch((err: unknown) => {
          const queryError =
            err instanceof Error ? err : new Error("Postgres query failed");
          finish(() => reject(queryError), queryError);
        });
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function handleHealth(_req: express.Request, res: express.Response) {
  let database: "connected" | "disconnected" = "disconnected";
  let redis: "connected" | "disconnected" = "disconnected";

  try {
    await checkPostgresHealth(pool, 2000);
    database = "connected";
  } catch (error) {
    console.error("PostgreSQL health check failed:", error);
  }

  try {
    if (!redisClient.isReady) {
      throw new Error("Redis client is not ready");
    }
    await redisClient.ping();
    redis = "connected";
  } catch (error) {
    console.error("Redis health check failed:", error);
  }

  const healthy = database === "connected" && redis === "connected";
  const payload = {
    status: healthy ? "success" : "error",
    message: healthy
      ? "TableTurn API is running"
      : "One or more dependencies are unavailable",
    checks: { database, redis },
    uptimeSeconds: Math.floor(process.uptime()),
    version: process.env.npm_package_version || "1.0.0",
    timestamp: new Date().toISOString(),
  };

  return res.status(healthy ? 200 : 503).json(payload);
}

app.get("/health", healthLimiter, handleHealth);
app.get("/api/v1/health", healthLimiter, handleHealth);

export async function startServer() {
  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
    await checkPostgresHealth(pool, 3000);

    return app.listen(PORT, () => {
      console.log(`TableTurn API running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to connect to dependencies:", error);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}
