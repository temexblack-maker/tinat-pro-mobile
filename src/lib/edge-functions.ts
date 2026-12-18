import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const DEFAULT_EDGE_TIMEOUT_MS = 15_000;
const NOTES_GEN_TIMEOUT_MS = 45_000;

export async function invokeEdgeFunction<TResponse>(
  functionName: string,
  body: Record<string, unknown>,
  options?: { timeoutMs?: number }
): Promise<TResponse> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase environment variables are not configured.');
  }

  const timeoutMs =
    options?.timeoutMs ??
    (functionName === 'ai-generate-notes' ? NOTES_GEN_TIMEOUT_MS : DEFAULT_EDGE_TIMEOUT_MS);
  const controller = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const invokePromise = supabase.functions.invoke<TResponse & { error?: string }>(
    functionName,
    {
      body,
      signal: controller.signal,
    }
  );

  const timeoutSec = Math.max(1, Math.round(timeoutMs / 1000));
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      controller.abort();
      reject(new Error(`Connection slow — request timed out after ${timeoutSec}s.`));
    }, timeoutMs);
  });

  // Prevent unhandled rejection if invokePromise rejects after timeout wins the race
  void invokePromise.catch(() => {});

  let data: (TResponse & { error?: string }) | null = null;
  let error: unknown = null;

  try {
    const res = await Promise.race([invokePromise, timeoutPromise]);
    data = res.data;
    error = res.error;
  } finally {
    if (timerId) clearTimeout(timerId);
  }

  if (error) {
    let detailedMessage =
      error instanceof Error ? error.message : `Function ${functionName} failed.`;
    const context = (error as { context?: Response }).context;
    if (context && typeof context.text === 'function') {
      try {
        const raw = await context.text();
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { error?: string; message?: string };
            detailedMessage = parsed.error || parsed.message || detailedMessage;
          } catch {
            detailedMessage = raw;
          }
        }
      } catch {
        // fallback to default error.message
      }
    }
    throw new Error(detailedMessage);
  }

  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(data.error);
  }
  if (!data) {
    throw new Error(`Empty response from ${functionName}.`);
  }
  return data;
}

export async function uriToArrayBuffer(uri: string): Promise<ArrayBuffer> {
  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error('Unable to read selected file.');
  }
  return response.arrayBuffer();
}
