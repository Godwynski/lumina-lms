"use client";

import { useRef, useState } from "react";
import { rowsHave, useLiveChanges } from "@/components/providers/RealtimeProvider";
import { useScanFeedback } from "@/hooks/use-scan-feedback";
import { recordAttendanceByCard, type AttendanceActionResult } from "@/lib/actions/attendance";

export type AttendanceMode = "in" | "out";
export type AttendanceOutcome = { ok: boolean; message: string; entry?: AttendanceActionResult };

const toKey = (id: string) => id.trim().toLowerCase();

/** Records check-ins and check-outs, typed or scanned, and remembers who cannot check in again yet. */
export function useAttendanceDesk(onRecorded: () => void) {
  const { playScanCue } = useScanFeedback();
  const [mode, setMode] = useState<AttendanceMode>("in");
  const [isProcessing, setIsProcessing] = useState(false);
  const busy = useRef(false);
  const [alreadyIn, setAlreadyIn] = useState<{ userId: string; userName: string; message: string; ids: string[] }[]>([]);

  // They checked out at another desk, or changes were missed: let the server decide again.
  useLiveChanges(['attendance'], (change) => {
    setAlreadyIn((people) => people.filter(({ userId }) => change.op !== 'RESYNC' && !rowsHave(change, 'user_id', userId)));
  });

  const isBlocked = (id: string) => mode === "in" && alreadyIn.some(({ ids }) => ids.includes(toKey(id)));

  const settle = (entry: AttendanceActionResult, id: string): AttendanceOutcome => {
    const { status, message, userId, userName } = entry;
    if (status !== "NOT_CHECKED_IN") {
      setAlreadyIn((people) => {
        const others = people.filter((person) => person.userId !== userId);
        if (status !== "ALREADY_IN") return others;
        const ids = people.find((person) => person.userId === userId)?.ids ?? [];
        return [...others, { userId, userName, message, ids: [...ids, toKey(id)] }];
      });
    }
    return { ok: status === "IN" || status === "OUT", message, entry };
  };

  /** Null when there is nothing to record: no ID, a blocked one, or another entry still saving. */
  const record = async (id: string, isManual: boolean): Promise<AttendanceOutcome | null> => {
    const cardNumber = id.trim();
    if (!cardNumber || busy.current || isBlocked(cardNumber)) return null;
    busy.current = true;
    setIsProcessing(true);
    let outcome: AttendanceOutcome;
    try {
      const result = await recordAttendanceByCard({ cardNumber, mode, isManual });
      outcome = result.success ? settle(result.data, cardNumber) : { ok: false, message: result.error };
    } catch {
      outcome = { ok: false, message: 'Could not verify this entry. Check the attendance log before retrying.' };
    }
    busy.current = false;
    setIsProcessing(false);
    playScanCue(outcome.ok ? "success" : "error");
    if (outcome.ok) onRecorded();
    return outcome;
  };

  return { mode, setMode, isProcessing, isBlocked, warning: alreadyIn.at(-1), record };
}

export type AttendanceDesk = ReturnType<typeof useAttendanceDesk>;
