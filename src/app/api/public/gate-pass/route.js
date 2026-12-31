import { NextResponse } from 'next/server';
import { getPublicGatePassByToken } from '@/app/actions/visitorGatePass';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const token = request.nextUrl?.searchParams?.get('t') || '';
    const res = await getPublicGatePassByToken(token);
    return NextResponse.json(res, {
      status: res.success ? 200 : res.expired ? 410 : 400,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not load gate pass.' },
      { status: 500 }
    );
  }
}
