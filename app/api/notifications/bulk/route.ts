import { sendBulkNotifications } from '@/lib/notifications'
import { NextResponse } from 'next/server'
import { BulkNotificationSchema } from '@/lib/validations/api'
import { withAuthApi } from '@/lib/api-utils'
import { logAuditActivity } from '@/lib/audit'

export const POST = withAuthApi(async (request, { supabase, user }) => {
  try {
    // Parse request body
    let rawBody: unknown;
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const parseResult = BulkNotificationSchema.safeParse(rawBody)
    if (!parseResult.success) {
      return NextResponse.json(
        { error: parseResult.error.issues[0]?.message || 'Missing required fields' },
        { status: 400 }
      )
    }

    const { userIds, target, title, content, type, priority, metadata } = parseResult.data

    // A whole audience is one INSERT … SELECT in SQL: reading the ids into the app stopped at 1,000 (M8).
    if (target) {
      const { data: count, error: rpcError } = await supabase.rpc('send_bulk_notifications_by_target', {
        p_target: target,
        p_title: title,
        p_content: content,
        p_type: type || 'SYSTEM',
        p_priority: priority || 'high',
        p_metadata: metadata || {},
      })
      if (rpcError) {
        console.error('Bulk notification RPC error:', rpcError)
        return NextResponse.json({ error: 'Failed to send bulk notifications' }, { status: 500 })
      }
      if (!count) {
        return NextResponse.json({ error: 'No recipients found for notification' }, { status: 400 })
      }
      await logAuditActivity(user.id, 'system', null, 'announcement_sent', `Sent "${title}" to ${count} people`, { target, title, content, count })
      return NextResponse.json({ success: true, count })
    }

    const resolvedUserIds = userIds || []
    if (resolvedUserIds.length === 0) {
      return NextResponse.json({ error: 'No recipients found for notification' }, { status: 400 })
    }

    // 3. Send bulk notifications
    const result = await sendBulkNotifications(resolvedUserIds, {
      title,
      content,
      type: type || 'SYSTEM',
      priority: priority || 'high',
      metadata: metadata || {}
    })

    if (!result.success) {
      console.error('Bulk notification send error:', result.error)
      return NextResponse.json({ error: 'Failed to send bulk notifications' }, { status: 500 })
    }

    const count = resolvedUserIds.length
    await logAuditActivity(user.id, 'system', null, 'announcement_sent', `Sent "${title}" to ${count} people`, { userIds: resolvedUserIds, title, content, count })
    return NextResponse.json({ success: true, count })
  } catch (error: unknown) {
    console.error('Bulk notification error:', error)
    return NextResponse.json({ error: 'Failed to send bulk notifications' }, { status: 500 })
  }
}, { allowedRoles: ['super_admin', 'librarian'] })
