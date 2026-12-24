'use client'

import React, { useState } from 'react'
import { Bell } from 'lucide-react'
import Link from 'next/link'
import { useNotifications, type Notification } from '@/hooks/use-notifications'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { NotificationList } from './NotificationList'
import { NotificationDetailsDialog } from './NotificationDetailsDialog'

export function NotificationBell() {
  const { 
    notifications, 
    unreadCount, 
    markAsRead, 
    markAllAsRead,
    loading,
    error,
    refresh
  } = useNotifications()
  const [menuOpen, setMenuOpen] = useState(false)
  const [selected, setSelected] = useState<Notification | null>(null)

  const handleOpen = (notification: Notification) => {
    if (!notification.is_read) markAsRead(notification.id)
    // Close the list first: two stacked dialogs made Escape hit the list instead of the details.
    setMenuOpen(false)
    setSelected(notification)
  }

  return (
    <>
    <Dialog open={menuOpen} onOpenChange={(open) => { setMenuOpen(open); if (open) void refresh(); }}>
      <DialogTrigger asChild>
        <Button 
          variant="ghost" 
          size="icon" 
          className="relative h-11 w-11 md:h-10 md:w-10 rounded-xl hover:bg-primary/5 hover:text-primary transition-all active:scale-95"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <Badge 
              variant="destructive" 
              className="absolute -top-0.5 -right-0.5 h-5 min-w-5 flex items-center justify-center p-1 text-2xs font-bold rounded-lg border-2 border-background animate-in zoom-in-50 duration-300"
            >
              {unreadCount > 9 ? '9+' : unreadCount}
            </Badge>
          )}
        </Button>
      </DialogTrigger>
      
      {/* Adaptive width: full on mobile (via padding/margins), 320px on sm+ */}
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[90dvh] w-[calc(100vw-2rem)] sm:max-w-sm p-0 gap-0 overflow-y-auto rounded-2xl border-border/40 shadow-2xl backdrop-blur-md bg-card/95"
      >
        <div className="pl-5 pr-12 py-4 flex flex-wrap items-center justify-between gap-x-3 bg-muted/5">
          <div className="flex flex-col gap-0.5">
            <DialogTitle className="text-sm font-bold text-foreground">Notifications</DialogTitle>
            {unreadCount > 0 && (
              <span className="text-xs font-medium text-primary">{unreadCount} new events</span>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              className="shrink-0 touch:min-h-11 text-xs font-semibold text-primary hover:text-primary/80 transition-colors"
              onClick={markAllAsRead}
            >
              Mark all read
            </button>
          )}
        </div>
        
        <hr className="m-0 opacity-50" />
        
        <div className="max-h-[350px] overflow-y-auto">
          <NotificationList 
            notifications={notifications}
            loading={loading}
            onMarkRead={markAsRead}
            onOpen={handleOpen}
            error={error}
            onRetry={() => void refresh()}
            variant="compact"
          />
        </div>
        
        <hr className="m-0 opacity-50" />
        
        <div className="p-3 bg-muted/5">
          <Link 
            href="/notifications" onClick={() => setMenuOpen(false)}
            className="flex w-full items-center justify-center py-2 touch:min-h-11 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors text-center"
          >
            Expand Activity Log
          </Link>
        </div>
      </DialogContent>
    </Dialog>

    <NotificationDetailsDialog notification={selected} onClose={() => setSelected(null)} />
    </>
  )
}
