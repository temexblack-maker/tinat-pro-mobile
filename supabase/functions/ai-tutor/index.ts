import {
  callGeminiWithFallback,
  corsHeaders,
  jsonResponse,
  requireAuth,
} from '../_shared/supabase.ts';

interface TutorRequest {
  prompt: string;
  subject?: string;
  grade?: string;
  language?: 'en' | 'am';
  history?: { role: 'user' | 'model'; text: string }[];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, adminClient } = await requireAuth(req);
    const body = (await req.json()) as TutorRequest;
    const prompt = (body.prompt ?? '').trim();
    if (!prompt || prompt.length > 4000) {
      return jsonResponse({ error: 'Prompt must be between 1 and 4000 characters.' }, 400);
    }

    const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
    if (!geminiKey) {
      return jsonResponse({ error: 'Server Gemini key is not configured.' }, 500);
    }

    const { data: profile } = await adminClient
      .from('profiles')
      .select('grade, stream, language, tier')
      .eq('id', user.id)
      .maybeSingle();

    const lang = body.language ?? profile?.language ?? 'en';
    const gradeLabel = body.grade ?? profile?.grade ?? 'Grades 9-12';
    const subjectLabel =
      body.subject && body.subject !== 'all' ? body.subject : 'General Studies';

    const systemInstruction = [
      'You are Tinat (ጥናት), a patient Ethiopian secondary school study coach.',
      `Student context: Grade ${gradeLabel}, Subject: ${subjectLabel}.`,
      lang === 'am'
        ? 'Respond primarily in clear Amharic (keep mathematical formulas and scientific symbols in standard notation).'
        : 'Respond in clear, concise English suitable for Ethiopian Grade 9-12 students.',
      'Explain concepts step by step, encourage active recall, and never fabricate citations.',
    ].join(' ');

    const contents = [
      ...(body.history ?? []).slice(-8).map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }],
      })),
      { role: 'user', parts: [{ text: prompt }] },
    ];

    const { model, data } = await callGeminiWithFallback(geminiKey, {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 1200 },
    });

    const candidates = (data?.candidates ?? []) as {
      content?: { parts?: { text?: string }[] };
    }[];
    const reply =
      candidates[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';

    return jsonResponse({ reply: reply.trim(), model });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error('ai-tutor unhandled error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected error in AI tutor.' },
      500
    );
  }
});
