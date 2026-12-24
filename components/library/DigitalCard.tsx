"use client";

import { useState } from "react";
import {
  QrCode,
  User,
} from "lucide-react";
import Image from "next/image";
import { PatronId } from "@/components/common/PatronId";
import { cn } from "@/lib/utils";

export interface LibraryCard {
  fullName: string;
  studentId: string;
  cardNumber: string;
  department: string;
  status: "active" | "pending" | "suspended" | "expired";
  avatarUrl?: string | null;
  address?: string;
  phone?: string;
  roleLabel?: string;
}

interface DigitalCardProps extends LibraryCard {
  qrUrl?: string | null;
  side?: "front" | "back";
  /** Fixed 560x353 layout for the image export. */
  exportMode?: boolean;
  cardId?: string;
  onQrClick?: () => void;
}

export default function DigitalCard({ side = "front", ...card }: DigitalCardProps) {
  return side === "back" ? <CardBack {...card} /> : <CardFront {...card} />;
}

/** The academic year starts in June. */
function currentAcademicYear(now = new Date()) {
  const startYear = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return `${startYear} - ${startYear + 1}`;
}

const STI_LOGO_SRC = "/images/sti-alabang-logo.png";

function CardBrandLogo({
  exportMode,
}: {
  exportMode?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-center",
        exportMode
          ? "px-2 py-1.5"
          : "px-1.5 py-1 [@container(min-width:520px)]:px-2 [@container(min-width:520px)]:py-1.5"
      )}
    >
      <Image
        src={STI_LOGO_SRC}
        alt="STI Alabang"
        width={290}
        height={232}
        className={cn(
          "w-auto object-contain",
          exportMode
            ? "h-[58px]"
            : "h-10 [@container(min-width:520px)]:h-[58px]"
        )}
        priority
        unoptimized
      />
    </div>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ID";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function CardFront({
  fullName,
  cardNumber,
  department,
  status,
  avatarUrl,
  qrUrl,
  exportMode,
  cardId,
  onQrClick,
}: Omit<DigitalCardProps, "side">) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const statusConfig = {
    active: "status-success",
    pending: "status-warning",
    suspended: "status-danger",
    expired: "status-neutral",
  };
  const initials = getInitials(fullName);
  const showAvatarImage = Boolean(avatarUrl) && !avatarFailed;

  return (
    <div className={cn("flex w-full items-center justify-center", exportMode ? "p-0" : "[container-type:inline-size] sm:p-3")}>
      <div
        id={cardId}
        className={cn(
          "relative rounded-none border border-foreground bg-[#e6e6e6]",
          exportMode
            ? "max-w-none overflow-hidden shadow-none"
            : "flex w-full max-w-[560px] flex-col shadow-[0_1px_2px_rgba(0,0,0,0.08)] [@container(min-width:520px)]:aspect-[1.586/1]"
        )}
        style={exportMode ? { width: 560, height: 353 } : undefined}
      >
        <div className={cn(
          "grid items-stretch border-b border-foreground bg-[#006cb7]",
          exportMode ? "grid-cols-[96px_1fr_auto]" : "grid-cols-[64px_1fr_auto] [@container(min-width:520px)]:grid-cols-[96px_1fr_auto]"
        )}>
          <CardBrandLogo exportMode={exportMode} />
          <div className={cn("flex items-center justify-center px-2", exportMode ? "py-3" : "py-2 [@container(min-width:520px)]:py-3")}>
            <h2 className={cn("text-center font-sans font-bold tracking-tight text-white", exportMode ? "text-[26px]" : "text-base [@container(min-width:320px)]:text-xl [@container(min-width:520px)]:text-[26px]")}>LIBRARY CARD</h2>
          </div>
          <div className={cn("flex items-start justify-end", exportMode ? "p-2" : "p-1.5 [@container(min-width:520px)]:p-2")}>
            {status !== "active" && (
              <span className={cn("inline-flex rounded border px-1.5 py-0.5 font-semibold uppercase", exportMode ? "text-[10px]" : "text-[11px]", statusConfig[status])}>
                {status}
              </span>
            )}
          </div>
        </div>

        <div className={cn(
          "grid items-center",
          exportMode
            ? "h-[calc(100%-72px)] grid-cols-[150px_1fr_102px] gap-4 p-4"
            : "flex-1 grid-cols-[minmax(0,80px)_minmax(0,1fr)] gap-2.5 p-2.5 [@container(min-width:420px)]:grid-cols-[100px_minmax(0,1fr)_84px] [@container(min-width:420px)]:gap-3 [@container(min-width:420px)]:p-3 [@container(min-width:520px)]:grid-cols-[150px_minmax(0,1fr)_102px] [@container(min-width:520px)]:gap-4 [@container(min-width:520px)]:p-4"
        )}>
          <div className="flex flex-col justify-start">
            <div className={cn(
              "w-full overflow-hidden border border-foreground bg-card",
              exportMode ? "h-[172px]" : "h-[104px] [@container(min-width:420px)]:h-[124px] [@container(min-width:520px)]:h-[172px]"
            )}>
              {showAvatarImage ? (
                <Image
                  src={avatarUrl!}
                  alt={fullName}
                  width={150}
                  height={172}
                  className="h-full w-full object-cover"
                  priority
                  unoptimized
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <div className={cn(
                  "flex h-full w-full flex-col items-center justify-center gap-1 bg-primary/10 text-primary",
                  exportMode ? "text-2xl" : "text-sm [@container(min-width:420px)]:text-base [@container(min-width:520px)]:text-2xl"
                )}>
                  <User className={cn("opacity-70", exportMode ? "h-6 w-6" : "h-5 w-5 [@container(min-width:520px)]:h-6 [@container(min-width:520px)]:w-6")} aria-hidden="true" />
                  <span className="font-bold tracking-tight">{initials}</span>
                </div>
              )}
            </div>
          </div>

          <div className={cn("flex min-w-0 flex-col justify-center", exportMode ? "gap-5" : "order-last col-span-2 gap-2.5 [@container(min-width:420px)]:order-none [@container(min-width:420px)]:col-span-1 [@container(min-width:420px)]:gap-3 [@container(min-width:520px)]:gap-5")}>
            <FieldLine label="Name" value={fullName} exportMode={exportMode} />
            <FieldLine label="Program" value={department} exportMode={exportMode} />
            <FieldLine label="Academic Year" exportMode={exportMode} value={currentAcademicYear()} />
          </div>

          <div className={cn("flex min-w-0 flex-col items-center justify-start", exportMode ? "gap-2" : "gap-1.5 [@container(min-width:520px)]:gap-2")}>
            <button
              type="button"
              onClick={onQrClick}
              disabled={!onQrClick}
              aria-label="Expand QR code"
              className={cn(
                exportMode ? "w-full" : "w-[104px] max-w-full [@container(min-width:420px)]:w-full",
                "border border-foreground bg-card p-1 shadow-[inset_0_1px_3px_rgba(0,0,0,0.1)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0068b3] rounded-none",
                onQrClick ? "cursor-pointer transition-all hover:scale-105 active:scale-95 hover:border-[#0068b3]" : "cursor-default"
              )}
            >
              {qrUrl ? (
                <Image
                  src={qrUrl}
                  alt={`QR code for ${cardNumber}`}
                  width={92}
                  height={92}
                  className="w-full h-auto object-contain"
                  unoptimized
                />
              ) : (
                <div className={cn("flex w-full items-center justify-center", exportMode ? "h-[92px]" : "h-[94px] [@container(min-width:420px)]:h-[72px] [@container(min-width:520px)]:h-[92px]")}>
                  <QrCode className="h-5 w-5 text-muted-foreground" />
                </div>
              )}
            </button>
            <div className="flex flex-col items-center leading-none">
              <p className={cn("font-mono font-bold tracking-tight text-foreground text-center", exportMode ? "break-all text-[14px]" : "break-words text-xs [@container(min-width:520px)]:text-[14px]")}><PatronId id={cardNumber} /></p>
              <p className={cn("mt-0.5 text-center font-bold uppercase tracking-tight text-foreground", exportMode ? "text-[8px]" : "text-[11px]")}>Scan</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function FieldLine({ label, value, exportMode }: { label: string; value: string; exportMode?: boolean }) {
  return (
    <div className="flex flex-col items-center min-w-0">
      <div className="w-full border-b border-foreground/40 pb-0.5 text-center min-w-0">
        <p className={cn(
          "font-sans font-bold leading-tight text-foreground",
          exportMode ? "line-clamp-2 text-[18px]" : "break-words text-sm [@container(min-width:520px)]:text-[17px]"
        )}>{value}</p>
      </div>
      <p className={cn(
        "pt-0.5 text-center font-sans font-bold uppercase tracking-wider text-foreground",
        "text-[11px]"
      )}>{label}</p>
    </div>
  );
}

function CardBack({
  address,
  phone,
  exportMode,
  cardId,
  roleLabel,
}: Omit<DigitalCardProps, "side">) {
  return (
    <div className={cn("flex w-full items-center justify-center", exportMode ? "p-0" : "[container-type:inline-size] sm:p-3")}>
      <div
        id={cardId}
        className={cn(
          "relative rounded-none border border-foreground bg-[#e6e6e6]",
          exportMode ? "max-w-none overflow-hidden shadow-none" : "flex w-full max-w-[560px] flex-col shadow-[0_1px_2px_rgba(0,0,0,0.08)] [@container(min-width:520px)]:aspect-[1.586/1]"
        )}
        style={exportMode ? { width: 560, height: 353 } : undefined}
      >
        <div className={cn(
          "grid items-stretch border-b border-foreground bg-[#006cb7]",
          exportMode ? "grid-cols-[96px_1fr]" : "grid-cols-[64px_1fr] [@container(min-width:520px)]:grid-cols-[96px_1fr]"
        )}>
          <CardBrandLogo exportMode={exportMode} />
          <div className={cn("flex items-center justify-center px-2", exportMode ? "py-3" : "py-2 [@container(min-width:520px)]:py-3")}>
            <h3 className={cn("text-center font-sans font-bold tracking-tight text-white", exportMode ? "text-[26px]" : "text-base [@container(min-width:320px)]:text-xl [@container(min-width:520px)]:text-[26px]")}>LIBRARY CARD</h3>
          </div>
        </div>

        <div className={cn(
          "grid grid-rows-[auto_1fr_auto] gap-2 p-2",
          exportMode 
            ? "h-[calc(100%-72px)] gap-3 p-4" 
            : "flex-1 [@container(min-width:420px)]:gap-3 [@container(min-width:420px)]:p-4"
        )}>
          <div className="grid gap-1.5">
            <div>
              <p className={cn("font-medium text-foreground", "text-xs")}>Address:</p>
              <div className={cn("mt-1 flex items-center border border-foreground bg-card px-2 py-0.5", exportMode ? "min-h-[1.75rem] text-xs" : "min-h-[1.75rem] break-words text-xs")}>
                {address || "N/A"}
              </div>
            </div>
            <div>
              <p className={cn("font-medium text-foreground", "text-xs")}>Contact No:</p>
              <div className={cn("mt-1 flex items-center border border-foreground bg-card px-2 py-0.5", exportMode ? "min-h-[1.75rem] text-xs" : "min-h-[1.75rem] break-words text-xs")}>
                {phone || "N/A"}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <h4 className={cn("text-center font-sans font-bold text-foreground", exportMode ? "text-[18px]" : "text-sm [@container(min-width:520px)]:text-[18px]")}>Important Reminders</h4>
            <ol className={cn("list-decimal space-y-0.5 pl-5 font-sans leading-tight text-foreground", exportMode ? "pl-6 text-[11px]" : "text-[11px] [@container(min-width:420px)]:pl-6")}>
              <li>This card is non-transferable.</li>
              <li>Present this card every time you borrow books and other library materials.</li>
              <li>Present this digital card at the desk for borrowing and attendance.</li>
            </ol>
          </div>

          <div className="flex items-end justify-end">
            <div className="flex flex-col items-end pb-1">
              <div className={cn("border-b border-foreground text-center", exportMode ? "min-w-[140px]" : "min-w-[100px] [@container(min-width:420px)]:min-w-[140px]")}>
                <p className={cn("font-sans font-bold text-foreground", exportMode ? "text-sm" : "text-xs [@container(min-width:420px)]:text-sm")}>{roleLabel || "Librarian"}</p>
              </div>
              <p className={cn("mt-0.5 uppercase tracking-widest text-foreground", exportMode ? "text-[8px]" : "text-[11px]")}>Signature</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
