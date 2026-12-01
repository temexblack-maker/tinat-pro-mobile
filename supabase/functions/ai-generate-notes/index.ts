import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';
import { addisDayKey, corsHeaders, jsonResponse, requireAuth } from '../_shared/supabase.ts';

interface GenerateNotesRequest {
  uploadId: string;
  requestId: string;
  subject?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, adminClient } = await requireAuth(req);
    const { uploadId, requestId, subject } = (await req.json()) as GenerateNotesRequest;
    if (!uploadId || !requestId) {
      return jsonResponse({ error: 'uploadId and requestId are required.' }, 400);
    }

    const geminiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiKey) {
      return jsonResponse({ error: 'Server Gemini key is not configured.' }, 500);
    }

    const dayKey = addisDayKey();

    // Idempotency check
    const { data: existingJob } = await adminClient
      .from('ai_jobs')
      .select('*')
      .eq('user_id', user.id)
      .eq('request_id', requestId)
      .maybeSingle();

    if (existingJob?.status === 'completed') {
      return jsonResponse(existingJob);
    }

    const [{ data: profile }, { data: settings }, { data: upload }, { data: quota }, { data: budget }] =
      await Promise.all([
        adminClient.from('profiles').select('tier').eq('id', user.id).single(),
        adminClient.from('app_settings').select('daily_ai_budget, plans').eq('id', 'global').single(),
        adminClient
          .from('uploads')
          .select('*')
          .eq('id', uploadId)
          .eq('user_id', user.id)
          .is('deleted_at', null)
          .single(),
        adminClient
          .from('daily_quotas')
          .select('ai_used')
          .eq('user_id', user.id)
          .eq('day_key', dayKey)
          .maybeSingle(),
        adminClient.from('ai_daily_budgets').select('count').eq('day_key', dayKey).maybeSingle(),
      ]);

    if (!upload) {
      return jsonResponse({ error: 'Private document not found.' }, 404);
    }

    const plans = (settings?.plans ?? []) as { tier: string; ai: number }[];
    const userPlan = plans.find((p) => p.tier === (profile?.tier ?? 'free')) ?? { ai: 2 };
    if ((quota?.ai_used ?? 0) >= userPlan.ai) {
      return jsonResponse({ error: 'Daily allowance reached. Resets at midnight Addis Ababa time.' }, 429);
    }
    if ((budget?.count ?? 0) >= (settings?.daily_ai_budget ?? 500)) {
      return jsonResponse({ error: 'Daily AI operating budget reached.' }, 429);
    }

    const { data: fileBlob, error: dlError } = await adminClient.storage
      .from('private-uploads')
      .download(upload.storage_path);

    if (dlError || !fileBlob) {
      return jsonResponse({ error: 'Unable to read uploaded document.' }, 404);
    }

    const bytes = new Uint8Array(await fileBlob.arrayBuffer());
    const parts: Record<string, unknown>[] = [
      {
        text: [
          'Analyze this student study document and return strictly valid JSON matching this shape:',
          '{ "summary": string[], "formulas": string[], "cards": [{ "front": string, "back": string, "page": number | null }], "limitations": string }',
          'Keep summary points concise, include key formulas/definitions, and generate 5-12 high-yield flashcards.',
        ].join('\n'),
      },
    ];

    if (upload.mime_type === 'application/pdf') {
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: encodeBase64(bytes),
        },
      });
    } else {
      const text = new TextDecoder().decode(bytes);
      if (text.trim().length < 30) {
        return jsonResponse({ error: 'Document has too little readable text.' }, 400);
      }
      parts.push({ text: text.slice(0, 120000) });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('Gemini notes error:', geminiRes.status, errText);
      return jsonResponse({ error: 'AI processing failed. Please retry.' }, 502);
    }

    const geminiJson = await geminiRes.json();
    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    const parsed = JSON.parse(rawText) as {
      summary?: string[];
      formulas?: string[];
      cards?: { front: string; back: string; page?: number | null }[];
      limitations?: string;
    };

    const result = {
      summary: Array.isArray(parsed.summary) ? parsed.summary : [],
      formulas: Array.isArray(parsed.formulas) ? parsed.formulas : [],
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      limitations: typeof parsed.limitations === 'string' ? parsed.limitations : '',
    };

    const { data: job, error: jobErr } = await adminClient
      .from('ai_jobs')
      .upsert(
        {
          user_id: user.id,
          upload_id: upload.id,
          request_id: requestId,
          day_key: dayKey,
          status: 'completed',
          result,
          completed_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,request_id' }
      )
      .select()
      .single();

    if (jobErr) throw jobErr;

    if (result.cards.length > 0) {
      await adminClient.from('flashcards').insert(
        result.cards.map((c) => ({
          user_id: user.id,
          subject: subject ?? null,
          front: c.front,
          back: c.back,
          page_ref: c.page ?? null,
          source_job_id: job.id,
        }))
      );
    }

    await Promise.all([
      adminClient.from('daily_quotas').upsert(
        { user_id: user.id, day_key: dayKey, ai_used: (quota?.ai_used ?? 0) + 1 },
        { onConflict: 'user_id,day_key' }
      ),
      adminClient.from('ai_daily_budgets').upsert(
        { day_key: dayKey, count: (budget?.count ?? 0) + 1 },
        { onConflict: 'day_key' }
      ),
    ]);

    return jsonResponse(job);
  } catch (err) {
    if (err instanceof Response) return err;
    console.error('ai-generate-notes error:', err);
    return jsonResponse({ error: 'Unable to generate study notes.' }, 500);
  }
});
