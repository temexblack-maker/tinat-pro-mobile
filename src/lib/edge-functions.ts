import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export async function invokeEdgeFunction<TResponse>(
  functionName: string,
  body: Record<string, unknown>
): Promise<TResponse> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase environment variables are not configured.');
  }

  const { data, error } = await supabase.functions.invoke<TResponse & { error?: string }>(
    functionName,
    { body }
  );

  if (error) {
    let detailedMessage = error.message || `Function ${functionName} failed.`;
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
