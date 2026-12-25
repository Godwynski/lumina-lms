"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Download, QrCode, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { bustAvatarCache } from "@/lib/utils/avatar-cache";
import DigitalCard, { type LibraryCard } from "./DigitalCard";

const CARD_WIDTH = 560;
const CARD_HEIGHT = 353;
const EXPORT_WIDTH = 1012;
const EXPORT_HEIGHT = 638;
const EXPORT_GAP = 20;
const EXPORT_PADDING = 16;
const FRONT_EXPORT_ID = "library-card-front-export-card";
const BACK_EXPORT_ID = "library-card-back-export-card";

// html-to-image can wait forever on a blocked font or cross-origin image, so every export step is bounded
// and the export always ends in either a download or an error toast.
const EXPORT_STEP_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out while ${label}`)), EXPORT_STEP_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load the card image"));
    image.src = src;
  });
}

async function captureCard(id: string) {
  const node = document.getElementById(id);
  if (!node) throw new Error("The card is not on the page");
  const { toPng } = await withTimeout(import("html-to-image"), "loading the image exporter");
  const png = await withTimeout(toPng(node, {
    pixelRatio: 2,
    cacheBust: true,
    backgroundColor: "#ffffff",
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    canvasWidth: CARD_WIDTH * 2,
    canvasHeight: CARD_HEIGHT * 2,
    style: { margin: "0", padding: "0", width: `${CARD_WIDTH}px`, height: `${CARD_HEIGHT}px`, transform: "none" },
  }), "rendering the card");
  return withTimeout(loadImage(png), "loading the card image");
}

/** Downloads one PNG with the front and back side by side. */
async function downloadCard(fileName: string) {
  const front = await captureCard(FRONT_EXPORT_ID);
  const back = await captureCard(BACK_EXPORT_ID);

  const canvas = document.createElement("canvas");
  canvas.width = EXPORT_WIDTH * 2 + EXPORT_GAP + EXPORT_PADDING * 2;
  canvas.height = EXPORT_HEIGHT + EXPORT_PADDING * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create the card image. Try again.");

  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, "#f2f7ff");
  gradient.addColorStop(0.5, "#ffffff");
  gradient.addColorStop(1, "#eefaf4");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(front, EXPORT_PADDING, EXPORT_PADDING, EXPORT_WIDTH, EXPORT_HEIGHT);
  ctx.drawImage(back, EXPORT_PADDING + EXPORT_WIDTH + EXPORT_GAP, EXPORT_PADDING, EXPORT_WIDTH, EXPORT_HEIGHT);

  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

type AssetStatus = { qr_url: string | null; profile_url: string | null; qr_exists: boolean; profile_exists: boolean };
type AssetError = { message: string; canRetry: boolean };

const QR_ERRORS: Record<number, AssetError> = {
  400: { message: "Your library ID is missing. Contact the library desk.", canRetry: false },
  401: { message: "Your session ended. Sign in again to load your card QR.", canRetry: false },
  403: { message: "Your account can't access this card QR. Contact the library desk.", canRetry: false },
  404: { message: "The card service is unavailable. Try again or contact the library desk.", canRetry: true },
  500: { message: "The card service couldn't load your QR. Try again.", canRetry: true },
};

/** The digital library card with its flip, enlarge-QR and export actions. */
export default function MyCardContainer({ card }: { card: LibraryCard }) {
  const { profile } = usePreferences();
  // The QR is a private file: its signed URL is loaded here, not passed in.
  const [assets, setAssets] = useState<{ qrUrl?: string; avatarUrl?: string }>({});
  const [isLoading, setIsLoading] = useState(true);
  const [assetError, setAssetError] = useState<AssetError | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [showBack, setShowBack] = useState(false);
  const [isQrOpen, setIsQrOpen] = useState(false);
  const requestRef = useRef(0);

  const loadAssets = useCallback(async () => {
    const request = ++requestRef.current;
    setIsLoading(true);
    setAssetError(null);

    let error: AssetError | null = null;
    let status: AssetStatus | undefined;
    try {
      const response = await fetch("/api/my-card/assets-status", { method: "GET", cache: "no-store" });
      if (response.ok) status = await response.json();
      else error = QR_ERRORS[response.status] ?? QR_ERRORS[500];
    } catch {
      error = QR_ERRORS[500];
    }
    // A newer request, such as one for another card owner, replaced this one.
    if (request !== requestRef.current) return;

    const qrUrl = status?.qr_exists ? status.qr_url : null;
    if (status && !qrUrl) {
      error = { message: "Your card QR isn't ready yet. Try again or contact the library desk.", canRetry: true };
    }
    setAssets((current) => ({
      qrUrl: qrUrl || current.qrUrl,
      avatarUrl: (status?.profile_exists && status.profile_url) || current.avatarUrl,
    }));
    setAssetError(error);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    setAssets({});
    void loadAssets();
  }, [card.studentId, loadAssets]);

  const exportCard = async () => {
    setIsExporting(true);
    try {
      const name = card.fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      await downloadCard(`sti-alabang-library-card-${name || card.studentId}.png`);
    } catch {
      toast.error("Couldn't export your card. Check your connection and try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const cardProps = {
    ...card,
    qrUrl: assets.qrUrl,
    avatarUrl: bustAvatarCache(profile?.avatar_url || assets.avatarUrl || card.avatarUrl, profile?.updated_at),
  };
  const sideClass = (visible: boolean) =>
    cn("transition-opacity duration-300", visible ? "relative opacity-100" : "invisible absolute inset-0 opacity-0");

  return (
    <div className="relative w-full">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Badge className="mb-1 h-6 border-none bg-primary/15 px-2.5 text-2xs font-semibold uppercase tracking-wider text-primary">Official Library ID</Badge>
          <h2 className="break-words text-lg font-bold tracking-tight text-foreground">{card.fullName}</h2>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0">
          <Button type="button" onClick={() => setShowBack((back) => !back)} variant="outline" size="sm" className="min-h-9 gap-1.5 text-xs font-semibold">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {showBack ? "Show card front" : "Show card back"}
          </Button>
          <Button type="button" onClick={exportCard} disabled={isExporting || isLoading || !assets.qrUrl} size="sm" className="min-h-9 gap-1.5 text-xs font-semibold">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {isExporting ? "Exporting..." : "Export"}
          </Button>
        </div>
      </div>

      {assetError && !assets.qrUrl && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span>{assetError.message}</span>
          {assetError.canRetry && (
            <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => void loadAssets()}>
              Retry
            </Button>
          )}
        </div>
      )}

      <div className="relative">
        <div id="library-card-front" className={sideClass(!showBack)}>
          <DigitalCard {...cardProps} side="front" onQrClick={() => setIsQrOpen(true)} />
        </div>
        <div id="library-card-back" className={sideClass(showBack)}>
          <DigitalCard {...cardProps} side="back" />
        </div>

        {/* Off-screen copies in the fixed size the image export needs */}
        <div className="pointer-events-none fixed left-[-12000px] top-0 opacity-0" inert aria-hidden>
          <div className="h-[353px] w-[560px] overflow-hidden">
            <DigitalCard {...cardProps} side="front" exportMode cardId={FRONT_EXPORT_ID} />
          </div>
          <div className="h-[353px] w-[560px] overflow-hidden">
            <DigitalCard {...cardProps} side="back" exportMode cardId={BACK_EXPORT_ID} />
          </div>
        </div>
      </div>

      <Dialog open={isQrOpen} onOpenChange={setIsQrOpen}>
        <DialogContent className="flex max-w-[320px] flex-col items-center gap-4 rounded-2xl border border-border/20 bg-card p-6 text-center shadow-xl sm:max-w-[360px]">
          <DialogHeader className="flex w-full min-w-0 flex-col items-center px-8">
            <DialogTitle className="break-words text-lg font-black uppercase tracking-tight text-foreground">{card.fullName}</DialogTitle>
            <DialogDescription className="mt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Library Card QR</DialogDescription>
          </DialogHeader>
          <div className="flex h-48 w-48 items-center justify-center rounded-2xl border border-foreground/20 bg-white p-3 shadow-inner sm:h-56 sm:w-56">
            {assets.qrUrl ? (
              <Image src={assets.qrUrl} alt={`QR code for ${card.cardNumber}`} width={200} height={200} className="h-full w-full object-contain" unoptimized />
            ) : (
              <QrCode className="h-12 w-12 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-col items-center gap-1">
            <p className="font-mono text-base font-black tracking-tighter text-foreground sm:text-lg">{card.cardNumber}</p>
            <p className="text-[0.6875rem] font-bold uppercase tracking-widest text-muted-foreground">Card Number</p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
