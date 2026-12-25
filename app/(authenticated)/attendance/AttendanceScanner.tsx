"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, LogIn, LogOut, QrCode, RefreshCcw, RefreshCw, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { PatronId } from "@/components/common/PatronId";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useScanner } from "@/hooks/use-scanner";
import { cn, formatDisplayTime } from "@/lib/utils";
import type { AttendanceDesk } from "./use-attendance-desk";
import toolbarStyles from "./AttendanceToolbar.module.css";

const ATTENDANCE_MODES = [
  { value: "in", label: "Check-In", Icon: LogIn },
  { value: "out", label: "Check-Out", Icon: LogOut },
] as const;

export function AttendanceScanner({ desk }: { desk: AttendanceDesk }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" aria-label="Scan QR"
          className={cn("app-toolbar-control", toolbarStyles.scanButton)} disabled={desk.isProcessing}>
          <Camera aria-hidden="true" />
          <span>Scan QR</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:max-w-md sm:p-6">
        <DialogHeader className="w-full px-6 pb-1 text-center">
          <DialogTitle className="text-base font-bold flex items-center justify-center gap-2">
            <ScanLine className="w-4 h-4 text-primary" aria-hidden="true" />
            Gate Attendance Scanner
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Scan a card, then confirm the attendance action.
          </DialogDescription>
        </DialogHeader>
        <ScannerPanel desk={desk} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so the camera and the last result go away with it. */
function ScannerPanel({ desk: { mode, setMode, isProcessing, isBlocked, warning, record } }: { desk: AttendanceDesk }) {
  const [pending, setPending] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState('');
  const isOpen = useRef(false);
  const isPendingBlocked = pending !== null && isBlocked(pending);

  const { cameraOpen, startScanner, stopCamera, isInitializing, cameraIssue, switchCamera, hasMultipleCameras, scannerId } = useScanner({
    onScan: async (value) => {
      if (!value.trim() || pending) return;
      // A second card read before the first is confirmed is ignored.
      setPending((current) => current ?? value.trim());
      setLastResult('');
    },
    isProcessing: isProcessing || pending !== null,
    scannerId: 'attendance-kiosk-scanner',
  });

  const start = useRef(startScanner);
  useEffect(() => {
    isOpen.current = true;
    void start.current();
    return () => { isOpen.current = false; };
  }, []);

  const register = async () => {
    const outcome = pending && await record(pending, false);
    if (!outcome) return;
    const { ok, message, entry } = outcome;
    if (!isOpen.current) {
      if (!ok) toast.error(message, { id: "attendance-error" });
      return;
    }
    setLastResult(ok && entry
      ? [entry.userName, entry.description.replace(/ successfully|\.$/g, ""), entry.recordedAt && formatDisplayTime(entry.recordedAt)].filter(Boolean).join(' · ')
      : message);
    // Someone who is already in stays ready, so staff can switch to check-out.
    if (entry?.status !== "ALREADY_IN") setPending(null);
  };

  return (
    <>
      <div role="group" aria-label="Scanner attendance mode" className="mx-auto grid w-full shrink-0 grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:w-fit">
        {ATTENDANCE_MODES.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            aria-pressed={mode === value}
            className={cn(
              "inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors xl:h-10",
              mode === value ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-background hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0 max-[14rem]:hidden" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div className="relative aspect-square max-w-[min(280px,50dvh)] [@media(max-height:14rem)]:max-w-[280px] mx-auto w-full overflow-hidden rounded-xl border border-border bg-muted/30">
        <div id={scannerId} className="h-full w-full [&>video]:object-cover [&>video]:h-full [&>video]:w-full" />
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none border-[12px] border-background/20 rounded-2xl" />

        {(isProcessing || isInitializing) && (
          <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background/60 backdrop-blur-sm">
            <Loader2 className="h-8 w-8 text-primary animate-spin mb-3" aria-hidden="true" />
            <span className="text-[0.6875rem] font-bold uppercase tracking-widest text-primary animate-pulse">
              {isInitializing ? 'Starting camera…' : 'Recording...'}
            </span>
          </div>
        )}

        {!cameraOpen && !isInitializing && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/80 backdrop-blur-sm">
            <QrCode className="h-10 w-10 text-muted-foreground/40 mb-4" aria-hidden="true" />
            <Button variant="outline" size="sm" className="h-11" onClick={() => startScanner()}>
              {cameraIssue ? <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden="true" /> : <Camera className="mr-2 h-3.5 w-3.5" aria-hidden="true" />}
              {cameraIssue ? 'Retry camera' : 'Start camera'}
            </Button>
          </div>
        )}

        {cameraOpen && (
          <div className="absolute bottom-4 inset-x-4 flex justify-between items-center z-20">
            <Button
              variant="secondary"
              size="icon"
              className={cn("size-11 bg-background", !hasMultipleCameras && "invisible")}
              onClick={switchCamera}
              aria-label="Switch camera"
              title="Switch Camera"
            >
              <RefreshCcw className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button variant="destructive" className="h-11 px-4" onClick={() => stopCamera()}>Stop camera</Button>
          </div>
        )}
      </div>
      {cameraIssue && !cameraOpen && !isInitializing && <p role="alert" className="status-danger rounded-xl border p-3 text-xs font-medium">{cameraIssue}</p>}

      {pending && (
        <div className="w-full space-y-3 rounded-xl border border-border p-3">
          <p className="text-center text-sm">Card ready: <span className="break-words font-mono"><PatronId id={pending} /></span></p>
          {isPendingBlocked && warning && (
            <p role="alert" className="text-center text-xs font-medium text-amber-700">
              {warning.message} — switch to Check-Out to log out.
            </p>
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11" disabled={isProcessing} onClick={() => setPending(null)}>Discard</Button>
            <Button type="button" className="h-11 flex-1 shadow-none" disabled={isProcessing || isPendingBlocked} onClick={() => void register()}>
              {mode === "in" ? "Register Check-In" : "Register Check-Out"}
            </Button>
          </div>
        </div>
      )}
      <div role="status" className="space-y-1 text-center empty:hidden">
        {lastResult && <p className="font-semibold text-foreground">{lastResult}</p>}
        {pending && !isProcessing && <p className="text-sm text-muted-foreground">Awaiting librarian confirmation</p>}
        {cameraOpen && !pending && !isProcessing && <p className="text-sm text-muted-foreground">Ready for next card</p>}
      </div>
    </>
  );
}
