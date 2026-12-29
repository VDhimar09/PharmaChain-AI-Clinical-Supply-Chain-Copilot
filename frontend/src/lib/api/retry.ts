import { ApiError } from "./types";

/**
 * React Query's default (three retries with backoff) keeps a page on its
 * loading state for 7+ seconds after the server has already answered with an
 * error. Never retry a request the server rejected; retry anything else once,
 * which is enough for a dropped connection.
 */
export function shouldRetryQuery(failureCount: number, error: Error): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 1;
}
