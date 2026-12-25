'use client'

import React from 'react'
import Link from 'next/link'
import { Notification } from '@/hooks/use-notifications'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn, timeAgo } from '@/lib/utils'
import { getTargetUrl, typeConfig } from './NotificationItem'

const TARGET_LABELS: Record<string, string> = { '/history': 'Open My Borrowing', '/student-catalog': 'Open Catalog' }

interface NotificationDetailsDialogProps {
  notification: Notification | null
  onClose: () => void
}

export function NotificationDetailsDialog({ notification, onClose }: NotificationDetailsDialogProps) {
  // Keep the last notification rendered while the close animation plays.
  const [shown, setShown] = React.useState(notification)
  if (notification && notification !== shown) setShown(notification)

  const config = typeConfig[shown?.type as keyof typeof typeConfig] || typeConfig.SYSTEM
  const Icon = config.icon
  const targetUrl = shown ? getTargetUrl(shown.type) : null

  return (
    <Dialog open={notification !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        {shown && (
          <>
            <DialogHeader className="text-left">
              <div className="flex flex-wrap items-center gap-2 pr-10">
                <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-semibold uppercase tracking-wider", config.bg, config.color)}>
                  <Icon className="h-3.5 w-3.5" />
                  {shown.type.replace(/_/g, ' ')}
                </span>
                {shown.priority === 'high' && (
                  <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    High priority
                  </span>
                )}
                <span className="text-xs text-muted-foreground">
                  {timeAgo(shown.created_at)}
                </span>
              </div>
              <DialogTitle className="break-words leading-snug pr-6">{shown.title}</DialogTitle>
            </DialogHeader>
            <DialogDescription className="max-h-[50vh] overflow-y-auto whitespace-pre-line break-words text-foreground/80">
              {shown.content}
            </DialogDescription>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
              {targetUrl && (
                <Button asChild>
                  <Link href={targetUrl} onClick={onClose}>{TARGET_LABELS[targetUrl]}</Link>
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
