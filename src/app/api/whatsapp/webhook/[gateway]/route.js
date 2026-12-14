import { getAdminClient } from '@/utils/supabase/adminClient';
import { receiveWebhook } from '@/lib/whatsappWebhookEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(request, context) {
  try {
    const { gateway } = await context.params;
    return await receiveWebhook(request, gateway, getAdminClient());
  } catch {
    return new Response('Webhook unavailable', { status: 503 });
  }
}

export { handle as GET, handle as POST };
