import { NextResponse } from 'next/server';
import { runMaintenanceTasks } from '@/lib/notifications';
import { withAuthApi } from '@/lib/api-utils';
import { logAuditActivity } from '@/lib/audit';

export const POST = withAuthApi(async (_request, { user }) => {
  try {
    const results = await runMaintenanceTasks();
    await logAuditActivity(user.id, 'system', null, 'maintenance_run', 'Ran the maintenance jobs by hand', { results });
    return NextResponse.json(results);
  } catch (error: unknown) {
    console.error('Maintenance task error:', error);
    return NextResponse.json({ error: 'Failed to run maintenance tasks' }, { status: 500 });
  }
}, { allowedRoles: ['super_admin'] });
