import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import {
  saveUserPushToken,
  deactivateUserPushToken,
  getUserRegisteredDevicesSummary,
  parseServiceAccount,
  pullDesktopPushInbox
} from '@/utils/fcmPushSender';
import { isWebPushConfigured } from '@/utils/webPushSender';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getPublicVapidKey() {
  return String(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim().replace(/^['"]|['"]$/g, '');
}

export async function GET(request) {
  const vapidPublicKey = getPublicVapidKey();
  const webPushConfigured = isWebPushConfigured();
  const fcmConfigured = Boolean(parseServiceAccount());

  try {
    const sessionClient = await createClient();
    const { data: { user } } = await sessionClient.auth.getUser();
    if (!user?.id) {
      return NextResponse.json({
        success: true,
        authenticated: false,
        vapidPublicKey,
        webPushConfigured,
        fcmConfigured
      });
    }
    const { searchParams } = new URL(request.url);
    const wantsDesktopInbox = searchParams.get('desktopInbox') === '1';
    const sinceTs = Number(searchParams.get('since') || 0);
    const [devices, desktopInbox] = await Promise.all([
      getUserRegisteredDevicesSummary(user.id),
      wantsDesktopInbox ? pullDesktopPushInbox(user.id, sinceTs) : Promise.resolve(null)
    ]);
    return NextResponse.json({
      success: true,
      authenticated: true,
      vapidPublicKey,
      webPushConfigured,
      fcmConfigured,
      devices,
      ...(desktopInbox ? { desktopInbox } : {})
    });
  } catch {
    return NextResponse.json({
      success: true,
      authenticated: false,
      vapidPublicKey,
      webPushConfigured,
      fcmConfigured
    });
  }
}

export async function POST(request) {
  try {
    const sessionClient = await createClient();
    const { data: { user }, error } = await sessionClient.auth.getUser();
    if (error || !user?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const fcmToken = String(body?.fcmToken || '').trim();
    const subscription = body?.subscription && typeof body.subscription === 'object' ? body.subscription : null;

    const hasValidFcm = Boolean(fcmToken && fcmToken.length >= 20);
    const hasValidWebPush = Boolean(
      subscription?.endpoint &&
      String(subscription.endpoint).startsWith('https://') &&
      subscription?.keys?.p256dh &&
      subscription?.keys?.auth
    );

    if (!hasValidFcm && !hasValidWebPush) {
      return NextResponse.json(
        { success: false, error: 'Valid fcmToken or Web Push subscription is required' },
        { status: 400 }
      );
    }

    const res = await saveUserPushToken({
      userId: user.id,
      company: body?.company || 'TNT00001',
      platform: body?.platform || (hasValidWebPush ? 'web' : 'android'),
      fcmToken: hasValidFcm ? fcmToken : '',
      subscription: hasValidWebPush ? subscription : null,
      appVersionCode: body?.appVersionCode ?? null,
      deviceModel: body?.deviceModel ?? null
    });

    return NextResponse.json({ success: true, ...res });
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Registration failed' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const sessionClient = await createClient();
    const { data: { user }, error } = await sessionClient.auth.getUser();
    if (error || !user?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const body = await request.json().catch(() => ({}));
    const res = await deactivateUserPushToken({
      userId: user.id,
      fcmToken: body?.fcmToken || '',
      endpoint: body?.endpoint || ''
    });
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Cleanup failed' }, { status: 500 });
  }
}
