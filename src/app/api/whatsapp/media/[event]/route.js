import { officialMedia } from '@/app/actions/whatsappOfficialOperations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, context) {
  const {event} = await context.params;
  const params = new URL(request.url).searchParams;
  const media = await officialMedia({event,workspace:params.get('workspace'),provider:params.get('provider')});
  return media || new Response('Media unavailable for this workspace.',{
    status:404,headers:{'Cache-Control':'private, no-store'}
  });
}
