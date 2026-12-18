import { NextResponse } from 'next/server';
import { requireCallCenterAccess, readWorkspaceAdmin, readPageCalls, privateHeaders } from '@/lib/callCenterPageData';
import { cdrError, readPlivoCdr } from '@/lib/plivoCdrSync';

export async function GET(req) {
  try {
    const context = await requireCallCenterAccess(req, { section: 'calllogs' });
    const params = new URL(req.url).searchParams;
    if (params.get('source') !== 'plivo') {
      const workspace = await readWorkspaceAdmin(context, { includeEndpoints: false });
      const result = await readPageCalls(context, params, workspace.agents, workspace.users);
      return NextResponse.json(result, { headers: privateHeaders });
    }
    try {
      return NextResponse.json(await readPlivoCdr(context, params), { headers: privateHeaders });
    } catch (error) {
      return NextResponse.json({ error: cdrError(error) }, { status: error.status || 503, headers: privateHeaders });
    }
  } catch (error) {
    return NextResponse.json(
      { error: error.status ? error.message : (error.message || 'Call logs could not be loaded. Please retry.') },
      { status: error.status || 503, headers: privateHeaders }
    );
  }
}
