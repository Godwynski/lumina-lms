'use client';

import { useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { resolveScan, checkoutBook, returnBook } from '@/lib/actions/circulation';
import { formatDisplayDate } from '@/lib/utils';
import { useScanFeedback } from './use-scan-feedback';
import { isBlocked } from '@/lib/borrowing-eligibility';
import type { ActiveStudent } from '@/components/circulation/MemberPreview';
import { errorText } from '@/lib/action-error';
import { describeBookCondition, isBookConditionComplete, type BookConditionInput } from '@/lib/book-condition';

// The RPCs return ISO timestamps; the review step shows them as-is.
const formatDate = (iso?: string) => (iso ? formatDisplayDate(iso) : undefined);

export type FlowMode = 'checkout' | 'return';

export interface PendingCheckout {
  bookQr: string;
  bookTitle: string;
  dueDate: string;
  idempotencyKey: string;
}

export interface PendingReturn {
  bookQr: string;
  bookTitle: string;
  studentName: string;
  dueDate?: string;
  borrowedAt?: string;
  fineAmount?: number;
  overdueDays?: number;
  /** Condition recorded when the copy was borrowed, e.g. "Torn"; null for older borrows. */
  borrowCondition?: string | null;
  idempotencyKey: string;
}

export const CHECKOUT_STEPS = [
  { id: 1, label: 'Library card' },
  { id: 2, label: 'Book / Item' },
  { id: 3, label: 'Review borrow' },
];

export const RETURN_STEPS = [
  { id: 1, label: 'Book / Item' },
  { id: 2, label: 'Review return' },
];

/** The borrow and return desk: what was scanned, which step comes next, and saving it. */
export function useCirculationWizard() {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<FlowMode>(searchParams.get('mode') === 'return' ? 'return' : 'checkout');
  const [activeStudent, setActiveStudent] = useState<ActiveStudent | null>(null);
  const [overrideReason, setOverrideReason] = useState<string | null>(null);
  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckout | null>(null);
  const [pendingReturn, setPendingReturn] = useState<PendingReturn | null>(null);
  // The book-condition check on the review step; required before confirming.
  const [bookCondition, setBookCondition] = useState<BookConditionInput | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const committingRef = useRef(false);
  const [isConfirmed, setIsConfirmed] = useState(false);
  /** What went wrong with the last scan or confirmation. It stays on the desk, next to what has to be corrected. */
  const [error, setError] = useState<string | null>(null);
  const [reservationData, setReservationData] = useState<{ ready: boolean; studentName?: string }>({ ready: false });
  const { playScanCue } = useScanFeedback();

  // Goes up on reset and mode switch, so a late answer never fills a cleared wizard or the wrong mode.
  const generationRef = useRef(0);
  const startRequest = () => {
    const generation = generationRef.current;
    return () => generation !== generationRef.current;
  };

  const isBlockedPendingOverride = mode === 'checkout' && isBlocked(activeStudent?.block) && !overrideReason;

  const checkoutStep = !activeStudent || isBlockedPendingOverride ? 1 : pendingCheckout ? 3 : 2;
  const returnStep = pendingReturn ? 2 : 1;
  const currentStep = isConfirmed ? 4 : mode === 'checkout' ? checkoutStep : returnStep;

  const handleReset = () => {
    generationRef.current++;
    setActiveStudent(null);
    setOverrideReason(null);
    setPendingCheckout(null);
    setPendingReturn(null);
    setBookCondition(null);
    setIsProcessing(false);
    setIsConfirmed(false);
    setError(null);
    setReservationData({ ready: false });
  };

  const switchMode = (newMode: FlowMode) => {
    if (committingRef.current || newMode === mode) return false;
    const url = new URL(window.location.href);
    url.searchParams.set('mode', newMode);
    window.history.replaceState(null, '', url);
    setMode(newMode);
    handleReset();
    return true;
  };

  const processScan = async (value: string, isManual = false): Promise<boolean> => {
    const isStale = startRequest();
    const refuse = (message: string) => {
      setError(message);
      playScanCue('error');
      return false;
    };
    setIsProcessing(true);
    setError(null);

    try {
      if (mode === 'return') {
        const result = await returnBook({ bookQr: value, previewOnly: true, isManual });
        if (isStale()) return false;
        if (!result.success) return refuse(result.error || 'Return validation failed.');
        const { data } = result;
        setBookCondition(null);
        setPendingReturn({
          bookQr: value,
          bookTitle: data.book_title!,
          studentName: data.student_name!,
          dueDate: formatDate(data.due_date),
          borrowedAt: formatDate(data.borrowed_at),
          fineAmount: Number(data.fine_amount ?? 0),
          overdueDays: Number(data.overdue_days ?? 0),
          borrowCondition: describeBookCondition(data.borrow_condition, data.borrow_condition_remarks),
          idempotencyKey: crypto.randomUUID(),
        });
      } else if (activeStudent) {
        const result = await checkoutBook({ studentCardQr: activeStudent.cardNumber, bookQr: value, previewOnly: true, isManual });
        if (isStale()) return false;
        if (!result.success) return refuse(result.error || 'Could not validate book.');
        setBookCondition(null);
        setPendingCheckout({
          bookQr: value,
          bookTitle: result.data.book_title!,
          dueDate: formatDate(result.data.due_date) ?? 'N/A',
          idempotencyKey: crypto.randomUUID(),
        });
      } else {
        const result = await resolveScan({ scanValue: value, expectedType: 'auto', isManual });
        if (isStale()) return false;
        if (!result.success || result.data.type !== 'student') return refuse(result.error || 'Invalid library card.');
        const student = result.data.data as ActiveStudent;
        setActiveStudent(student);
        setOverrideReason(null);
        if (isBlocked(student.block)) {
          // The block panel says why and what can be done.
          playScanCue('error');
          return true;
        }
      }
      playScanCue('success');
      return true;
    } catch (error) {
      if (isStale()) return false;
      return refuse(errorText(error, 'Process failed.'));
    } finally {
      if (!isStale()) setIsProcessing(false);
    }
  };

  const confirmAction = async (settleFine = false, resolution?: 'PAID' | 'CONDONED', remarks?: string) => {
    if (committingRef.current) return;
    if (!isBookConditionComplete(bookCondition)) {
      setError('Check the book condition before confirming.');
      return;
    }
    committingRef.current = true;
    const isStale = startRequest();
    const confirmed = { previewOnly: false, isManual: true, condition: bookCondition };
    setIsProcessing(true);
    setError(null);
    setIsCommitting(true);

    try {
      if (mode === 'checkout' && activeStudent && pendingCheckout) {
        const result = await checkoutBook({
          ...confirmed,
          studentCardQr: activeStudent.cardNumber,
          bookQr: pendingCheckout.bookQr,
          idempotencyKey: pendingCheckout.idempotencyKey,
          ...(overrideReason ? { overrideReason } : {}),
        });
        if (isStale()) return;
        if (result.success) setIsConfirmed(true);
        else setError(result.error || 'Failed to confirm borrow.');
      } else if (mode === 'return' && pendingReturn) {
        const note = remarks?.trim();
        const result = await returnBook({
          ...confirmed,
          bookQr: pendingReturn.bookQr,
          idempotencyKey: pendingReturn.idempotencyKey,
          settleFine,
          ...(settleFine && resolution ? { resolution, ...(note ? { remarks: note } : {}) } : {}),
        });
        if (isStale()) return;
        if (result.success) {
          setIsConfirmed(true);
          if (result.data.reservation_ready) setReservationData({ ready: true, studentName: result.data.reserved_for });
        } else {
          setError(result.error || 'Failed to confirm return.');
        }
      }
    } catch (error) {
      if (!isStale()) setError(errorText(error, 'Network failure during confirmation.'));
    } finally {
      committingRef.current = false;
      setIsCommitting(false);
      if (!isStale()) setIsProcessing(false);
    }
  };

  return {
    mode,
    steps: mode === 'checkout' ? CHECKOUT_STEPS : RETURN_STEPS,
    currentStep,
    activeStudent,
    overrideReason,
    setOverrideReason,
    isBlockedPendingOverride,
    pendingCheckout,
    pendingReturn,
    bookCondition,
    setBookCondition,
    isProcessing,
    isCommitting,
    isConfirmed,
    error,
    clearError: () => setError(null),
    reservationData,
    switchMode,
    handleReset,
    processScan,
    confirmAction,
  };
}
