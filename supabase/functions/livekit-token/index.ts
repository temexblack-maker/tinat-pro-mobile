import { encodeBase64Url } from 'https://deno.land/std@0.224.0/encoding/base64url.ts';
import { addisDayKey, corsHeaders, jsonResponse, requireAuth } from '../_shared/supabase.ts';

interface LiveKitTokenRequest {
  roomCode?: string;
  title?: string;
  subject?: string;
  mode: 'create' | 'join';
}

async function signLiveKitJwt(
  apiKey: string,
  apiSecret: string,
  identity: string,
  name: string,
  roomName: string
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = encodeBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: apiKey,
        sub: identity,
        name,
        nbf: now - 10,
        exp: now + 2 * 60 * 60, // 2-hour short-lived token
        video: {
          roomJoin: true,
          room: roomName,
          canPublish: true,
          canSubscribe: true,
          canPublishData: true,
        },
      })
    )
  );

  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput)));
  return `${signingInput}.${encodeBase64Url(sig)}`;
}

function randomRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const buf = crypto.getRandomValues(new Uint8Array(6));
  for (const b of buf) out += alphabet[b % alphabet.length];
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { user, adminClient } = await requireAuth(req);
    const body = (await req.json()) as LiveKitTokenRequest;

    const apiKey = Deno.env.get('LIVEKIT_API_KEY');
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET');
    const wsUrl = Deno.env.get('LIVEKIT_URL');
    if (!apiKey || !apiSecret || !wsUrl) {
      return jsonResponse({ error: 'LiveKit server credentials are not configured.' }, 500);
    }

    const dayKey = addisDayKey();
    const [{ data: profile }, { data: settings }, { data: quota }] = await Promise.all([
      adminClient.from('profiles').select('nickname, tier').eq('id', user.id).single(),
      adminClient.from('app_settings').select('plans').eq('id', 'global').single(),
      adminClient
        .from('daily_quotas')
        .select('live_used, ai_used')
        .eq('user_id', user.id)
        .eq('day_key', dayKey)
        .maybeSingle(),
    ]);

    const plans = (settings?.plans ?? []) as { tier: string; live: number }[];
    const userPlan = plans.find((p) => p.tier === (profile?.tier ?? 'free')) ?? { live: 1 };
    if ((quota?.live_used ?? 0) >= userPlan.live) {
      return jsonResponse({ error: 'Daily live study allowance reached.' }, 429);
    }

    let room;
    if (body.mode === 'create') {
      const code = randomRoomCode();
      const { data: created, error } = await adminClient
        .from('study_rooms')
        .insert({
          room_code: code,
          title: (body.title ?? 'Focused Study Room').trim().slice(0, 80),
          subject: (body.subject ?? 'general').trim(),
          host_id: user.id,
        })
        .select()
        .single();
      if (error) throw error;
      room = created;
    } else {
      const code = (body.roomCode ?? '').trim().toUpperCase();
      if (!code) return jsonResponse({ error: 'Room code is required.' }, 400);
      const { data: found } = await adminClient
        .from('study_rooms')
        .select('*')
        .eq('room_code', code)
        .eq('is_active', true)
        .maybeSingle();
      if (!found) return jsonResponse({ error: 'Active study room not found.' }, 404);
      room = found;
    }

    await adminClient.from('daily_quotas').upsert(
      {
        user_id: user.id,
        day_key: dayKey,
        ai_used: quota?.ai_used ?? 0,
        live_used: (quota?.live_used ?? 0) + 1,
      },
      { onConflict: 'user_id,day_key' }
    );

    const token = await signLiveKitJwt(
      apiKey,
      apiSecret,
      user.id,
      profile?.nickname ?? 'Student',
      room.room_code
    );

    // Join with audio active and camera off by default so weak networks stay connected
    return jsonResponse({
      token,
      wsUrl,
      roomCode: room.room_code,
      title: room.title,
      subject: room.subject,
      defaults: {
        audioEnabled: true,
        videoEnabled: false,
      },
    });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error('livekit-token error:', err);
    return jsonResponse({ error: 'Unable to issue study room token.' }, 500);
  }
});
