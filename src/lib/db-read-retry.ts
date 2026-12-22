const connectionErrors = new Set([
  "PROTOCOL_CONNECTION_LOST",
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
]);

// Restrict reconnects to standalone reads. Locks, multiple statements, session
// assignments and writes must keep their original transaction semantics.
export function isRetryableRead(sql: string) {
  const query = sql.trim().replace(/;$/, "");
  return (
    /^(SELECT|WITH)\b/i.test(query) &&
    !/;|\b(?:INSERT|UPDATE|DELETE|REPLACE|CALL|CREATE|ALTER|DROP|TRUNCATE)\b|\bFOR\s+SHARE\b|\bLOCK\s+IN\s+SHARE\b|\bINTO\s+(?:OUTFILE|DUMPFILE|@)|:=|\b(?:GET_LOCK|RELEASE_LOCK|SLEEP|BENCHMARK)\s*\(/i.test(
      query,
    )
  );
}

export async function retryRead<T>(
  read: () => Promise<T>,
  eligible: boolean,
  wait: () => Promise<void> = () =>
    new Promise((resolve) => setTimeout(resolve, 100)),
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (
      !eligible ||
      !connectionErrors.has((error as { code?: string })?.code || "")
    )
      throw error;
    await wait();
    // mysql2 removes fatal connections from its pool. This gets a fresh lease.
    return read();
  }
}
