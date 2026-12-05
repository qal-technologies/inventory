import { NextRequest, NextResponse } from 'next/server';
import { providerFor, supabaseUpdatePassword } from '@/lib/storage/database';

export async function POST(req: NextRequest) {
  if (providerFor('access') !== 'supabase')
    return NextResponse.json(
      { error: 'Password reset is unavailable for this database mode.' },
      { status: 400 },
    );
  
  try {
    const { accessToken, password } = await req.json();
    if (
      typeof accessToken !== 'string' ||
      typeof password !== 'string' ||
      password.length < 8
    )
      return NextResponse.json(
        {
          error:
            'Use a valid reset link and a password of at least 8 characters.',
        },
        { status: 400 },
      );
    await supabaseUpdatePassword(accessToken, password);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Password reset failed' },
      { status: 400 },
    );
  }
}
