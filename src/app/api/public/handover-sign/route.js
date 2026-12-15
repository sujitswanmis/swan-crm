import { NextResponse } from 'next/server';
import {
  getPublicHandoverReceiptByToken,
  savePublicHandoverSignatures,
} from '@/app/actions/complianceAssets';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const token = request.nextUrl?.searchParams?.get('t') || '';
    const res = await getPublicHandoverReceiptByToken(token);
    return NextResponse.json(res, { status: res.success ? 200 : res.expired ? 410 : 400 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not load handover link.' },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const res = await savePublicHandoverSignatures({
      token: body?.token || '',
      issuerDataUrl: body?.issuerDataUrl || '',
      employeeDataUrl: body?.employeeDataUrl || '',
      photoDataUrl: body?.photoDataUrl || '',
      issuerName: body?.issuerName || '',
      employeeName: body?.employeeName || '',
    });
    return NextResponse.json(res, { status: res.success ? 200 : res.expired ? 410 : 400 });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save signature.' },
      { status: 500 }
    );
  }
}
