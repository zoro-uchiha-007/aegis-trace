import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

function getServerAuthClient() {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';
  const key =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    '';

  if (!url || !key || url.includes('mock.supabase.co')) {
    return null;
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function isRateLimitError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('rate limit') ||
    lower.includes('too many') ||
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('429')
  );
}

export async function POST(request: NextRequest) {
  let body: { action?: string; email?: string; password?: string; redirectTo?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const action = body.action;
  const email = (body.email || '').trim();
  const password = body.password || '';

  const supabase = getServerAuthClient();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Authentication service unavailable. Please check server configuration.' },
      { status: 503 },
    );
  }

  try {
    if (action === 'signin') {
      if (!email || !password) {
        return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        return NextResponse.json(
          { error: error.message || 'Invalid email or password.' },
          { status: 401 },
        );
      }
      if (!data?.user?.id) {
        return NextResponse.json({ error: 'Sign in failed. Please try again.' }, { status: 401 });
      }
      return NextResponse.json({ userId: data.user.id });
    }

    if (action === 'signup') {
      if (!email || !password) {
        return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
      }
      if (password.length < 6) {
        return NextResponse.json(
          { error: 'Password must be at least 6 characters.' },
          { status: 400 },
        );
      }

      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) {
        const msg = error.message || 'Registration failed.';
        if (isRateLimitError(msg)) {
          return NextResponse.json(
            { error: 'Too many signup attempts. Please wait a minute and try again.', rateLimited: true },
            { status: 429 },
          );
        }
        return NextResponse.json({ error: msg }, { status: 400 });
      }

      const userId = data?.user?.id || null;
      if (data?.session && userId) {
        return NextResponse.json({ userId, sessionReady: true, needsEmailConfirmation: false });
      }

      if (userId) {
        // Attempt auto sign-in in case confirm-email is disabled
        const auto = await supabase.auth.signInWithPassword({ email, password });
        if (auto.data?.user?.id) {
          return NextResponse.json({
            userId: auto.data.user.id,
            sessionReady: true,
            needsEmailConfirmation: false,
          });
        }
        return NextResponse.json({
          userId,
          sessionReady: false,
          needsEmailConfirmation: true,
        });
      }

      return NextResponse.json({ error: 'Registration failed. Please try again.' }, { status: 400 });
    }

    if (action === 'reset') {
      if (!email) {
        return NextResponse.json({ error: 'Email is required.' }, { status: 400 });
      }
      const origin = new URL(request.url).origin;
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/login`,
      });
      if (error) {
        const msg = error.message || 'Failed to send reset email.';
        return NextResponse.json(
          { error: isRateLimitError(msg) ? 'Too many reset requests. Please wait a minute.' : msg },
          { status: isRateLimitError(msg) ? 429 : 400 },
        );
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Unsupported auth action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'An unexpected error occurred.' },
      { status: 500 },
    );
  }
}
