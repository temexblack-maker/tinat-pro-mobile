import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function addisDayKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Addis_Ababa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export async function requireAuth(req: Request) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    throw jsonResponse({ error: 'Missing Authorization header. Please sign in again.' }, 401);
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    throw jsonResponse({ error: 'Empty Bearer token. Please sign in again.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? serviceRoleKey;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const {
    data: { user },
    error,
  } = await userClient.auth.getUser(token);

  if (error || !user) {
    throw jsonResponse(
      { error: error?.message ? `Session invalid: ${error.message}` : 'Invalid or expired session.' },
      401
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey);
  return { user, adminClient };
}

const STANDARD_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.0-flash',
];

const FAST_GEMINI_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash-lite',
  'gemini-2.0-flash',
];

async function discoverFlashModels(geminiKey: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(geminiKey)}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    return (data.models ?? [])
      .filter((m) => {
        const name = m.name ?? '';
        return (
          /^models\/gemini-.*flash/i.test(name) &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          !/(tts|image|audio|video|live|embed|aqa|robotics|computer|vision|gemma|native-audio)/i.test(
            name
          )
        );
      })
      .map((m) => m.name!.replace(/^models\//, ''));
  } catch {
    return [];
  }
}

export async function callGeminiWithFallback(
  geminiKey: string,
  payload: Record<string, unknown>,
  options?: { fastMode?: boolean }
): Promise<{ model: string; data: Record<string, unknown> }> {
  const failures: string[] = [];
  const tried = new Set<string>();
  const fastMode = options?.fastMode !== false;
  const preferredModels = fastMode ? FAST_GEMINI_MODELS : STANDARD_GEMINI_MODELS;

  async function tryModels(models: string[]) {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);

      let requestPayload = payload;
      if (fastMode && model.startsWith('gemini-2.5')) {
        const baseGen =
          (payload.generationConfig as Record<string, unknown> | undefined) ?? {};
        requestPayload = {
          ...payload,
          generationConfig: {
            ...baseGen,
            thinkingConfig: { thinkingBudget: 0 },
          },
        };
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        }
      );

      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        return { model, data };
      }

      const errText = await res.text();
      let reason = errText;
      try {
        const parsed = JSON.parse(errText) as { error?: { message?: string } };
        if (parsed?.error?.message) reason = parsed.error.message;
      } catch {
        // keep raw text
      }

      console.error(`Gemini model ${model} failed (${res.status}):`, reason);
      failures.push(`${model} (${res.status}): ${reason}`);

      // Key invalid / permission denied: don't waste retries on other models
      if (res.status === 401 || res.status === 403) {
        throw jsonResponse(
          {
            error: `Gemini API key/request rejected (${res.status}): ${reason}`,
            geminiStatus: res.status,
          },
          502
        );
      }
    }
    return null;
  }

  const firstPass = await tryModels(preferredModels);
  if (firstPass) return firstPass;

  const discovered = await discoverFlashModels(geminiKey);
  if (discovered.length > 0) {
    const secondPass = await tryModels(discovered);
    if (secondPass) return secondPass;
  }

  throw jsonResponse(
    {
      error: `All Gemini flash models failed. Last error: ${failures[failures.length - 1] ?? 'Unknown error'}`,
      attempts: failures,
    },
    502
  );
}
