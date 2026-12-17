import {
  callGeminiWithFallback,
  corsHeaders,
  jsonResponse,
  requireAuth,
} from '../_shared/supabase.ts';

interface TutorRequest {
  mode?: 'chat' | 'generate_quiz' | 'explain_question';
  prompt?: string;
  subject?: string;
  grade?: string;
  chapter?: string;
  topic?: string;
  difficulty?: string;
  count?: number;
  language?: 'en' | 'am';
  question?: string;
  options?: string[];
  correct_index?: number;
  imageBase64?: string;
  imageMimeType?: string;
  history?: { role: 'user' | 'model'; text: string }[];
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, adminClient } = await requireAuth(req);
    const body = (await req.json()) as TutorRequest;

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

    if (body.mode === 'generate_quiz') {
      const count = Math.max(1, Math.min(25, Number(body.count ?? 5)));
      const topicLabel = (body.chapter || body.topic || 'Core curriculum review').trim();
      const difficulty = (body.difficulty || 'medium').trim();

      const langRule =
        lang === 'am'
          ? 'Write all questions, answer options, and explanations in clear, natural Amharic while keeping mathematical equations, chemical symbols, and scientific units in standard readable Unicode notation.'
          : 'Write all questions, answer options, and explanations in clear, concise English suitable for Ethiopian secondary school students.';

      const noLatexRule =
        'NEVER output LaTeX syntax or dollar signs ($, \\frac, \\lim, \\cdot). Write all math, physics, and chemistry expressions in clean, human-readable Unicode text (e.g., lim (x → 2) of (x² − 4) / (x − 2) = 4).';

      const quizPrompt = [
        `Generate ${count} original multiple-choice questions for Ethiopian Grade ${gradeLabel} ${subjectLabel}.`,
        `Chapter/Topic focus: ${topicLabel}. Difficulty: ${difficulty}.`,
        langRule,
        noLatexRule,
        'Return ONLY a strict JSON object matching this exact schema:',
        '{"questions":[{"question":"string","options":["string","string","string","string"],"correct_index":0,"explanation":"string"}]}',
        'Each question MUST have exactly 4 distinct options and a valid correct_index from 0 to 3.',
      ].join('\n');

      const { model, data } = await callGeminiWithFallback(geminiKey, {
        systemInstruction: {
          parts: [
            {
              text: `You are an expert Ethiopian Grade 9-12 and EUEE exam author. Return strictly valid JSON with no markdown or commentary. ${noLatexRule}`,
            },
          ],
        },
        contents: [{ role: 'user', parts: [{ text: quizPrompt }] }],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 4000,
          responseMimeType: 'application/json',
        },
      });

      const candidates = (data?.candidates ?? []) as {
        content?: { parts?: { text?: string }[] };
      }[];
      const rawText = candidates[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '{}';
      const cleaned = stripJsonFences(rawText);
      const parsed = JSON.parse(cleaned) as {
        questions?: {
          question?: string;
          options?: string[];
          correct_index?: number;
          explanation?: string;
        }[];
      };

      const validQuestions = (parsed.questions ?? [])
        .filter(
          (q) =>
            typeof q.question === 'string' &&
            Array.isArray(q.options) &&
            q.options.length === 4 &&
            typeof q.correct_index === 'number' &&
            q.correct_index >= 0 &&
            q.correct_index <= 3
        )
        .map((q) => ({
          question: q.question!.trim(),
          options: q.options!.map((o) => String(o).trim()),
          correct_index: q.correct_index!,
          explanation: (q.explanation ?? '').trim(),
        }));

      return jsonResponse({ questions: validQuestions, model });
    }

    const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const promptInput = (body.prompt ?? '').trim().slice(0, 3500);
    const prompt = promptInput || (rawImage ? 'Solve and explain this textbook or exam question step by step.' : '');
    if (!prompt || prompt.length > 3500) {
      return jsonResponse({ error: 'Prompt must be between 1 and 3500 characters.' }, 400);
    }

    const systemInstruction = [
      'You are Tinat (ጥናት), a patient Ethiopian secondary school study coach.',
      `Student context: Grade ${gradeLabel}, Subject: ${subjectLabel}.`,
      lang === 'am'
        ? 'Respond in clear, natural Amharic (keep mathematical formulas, chemical equations, and scientific notation readable).'
        : 'Respond in clear, concise English suitable for Ethiopian Grade 9-12 students.',
      'Explain concepts step by step, encourage active recall, and never fabricate citations.',
      'NEVER output LaTeX syntax or dollar signs ($, \\frac, \\lim, \\cdot). Write all math, physics, and chemistry expressions in clean, human-readable Unicode text (e.g., lim (x → 2) of (x² − 4) / (x − 2) = 4).',
    ].join(' ');

    const userParts: Record<string, unknown>[] = [{ text: prompt }];
    if (rawImage) {
      userParts.push({
        inlineData: {
          mimeType: (body.imageMimeType || 'image/jpeg').trim(),
          data: rawImage,
        },
      });
    }

    const contents = [
      ...(body.history ?? []).slice(-6).map((turn) => ({
        role: turn.role,
        parts: [{ text: (turn.text ?? '').trim().slice(0, 1200) }],
      })),
      { role: 'user', parts: userParts },
    ];

    const { model, data } = await callGeminiWithFallback(geminiKey, {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 600 },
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
