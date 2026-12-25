'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FineSettlementDialog } from '@/components/common/FineSettlementDialog';
import { BorrowingBlockPanel } from './BorrowingBlockPanel';
import { CirculationStepper } from './CirculationStepper';
import { ScanStep } from './steps/ScanStep';
import { ReviewStep } from './steps/ReviewStep';
import { BookConditionCheck } from './BookConditionCheck';
import { isBookConditionComplete } from '@/lib/book-condition';
import { SuccessStep } from './steps/SuccessStep';
import { MemberPreview } from './MemberPreview';
import { useCirculationWizard } from '@/hooks/use-circulation-wizard';
import { usePreferences } from '@/components/providers/PreferencesProvider';
import { isManager } from '@/lib/auth/permissions';
import { count } from '@/lib/format-count';
import type { UserRole } from '@/lib/types';
import styles from './CirculationWizard.module.css';

/** The borrow and return desk. What was scanned and saved lives in useCirculationWizard. */
export function CirculationWizard({ userRole }: { userRole?: UserRole | null } = {}) {
  const { role } = usePreferences();
  const canOverrideBlock = isManager(userRole ?? role);

  const {
    mode,
    steps,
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
    clearError,
    reservationData,
    switchMode,
    handleReset: resetWizard,
    processScan,
    confirmAction,
  } = useCirculationWizard();

  // View-only step override for going back. The hook derives `reachedStep` from
  // the scanned data, so stepping back never clears the student or the draft.
  const [session, setSession] = useState(0);
  const reachedStep = currentStep;
  const [viewStep, setViewStep] = useState<number | null>(null);
  const step = isConfirmed || viewStep === null ? reachedStep : Math.min(viewStep, reachedStep);
  const canNavigate = !isConfirmed && !isProcessing && !isCommitting;

  const [isSettleModalOpen, setIsSettleModalOpen] = useState(false);
  const [penaltyOutcome, setPenaltyOutcome] = useState('');
  const stageId = useId();
  const headerRef = useRef<HTMLElement>(null);

  const goToStep = (id: number) => {
    if (!canNavigate || id < 1 || id > reachedStep) return;
    clearError();
    setViewStep(id < reachedStep ? id : null);
  };
  const handleReset = () => {
    setViewStep(null);
    setSession(n => n + 1);
    setIsSettleModalOpen(false);
    resetWizard();
  };
  const handleSwitchMode = (next: typeof mode) => {
    if (!switchMode(next)) return;
    setViewStep(null);
    setIsSettleModalOpen(false);
  };
  // A successful scan produces a fresh draft, so resume at the furthest step.
  const handleScan: typeof processScan = async (value, isManual) => {
    const ok = await processScan(value, isManual);
    if (ok) setViewStep(null);
    return ok;
  };
  // Stepped back to student identification with a student already scanned.
  const isCardStep = mode === 'checkout' && step === 1;
  const reviewingStudent = isCardStep && !!activeStudent && !isBlockedPendingOverride;

  const stageRef = useRef<HTMLElement>(null);
  const stageKey = `${mode}:${step}:${session}:${isBlockedPendingOverride}`;
  const previousAnimationStage = useRef(stageKey);
  useLayoutEffect(() => {
    if (previousAnimationStage.current === stageKey) return;
    previousAnimationStage.current = stageKey;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // Animate the new panel in place without delaying input or measuring layout.
    const animation = stageRef.current?.animate?.(
      [{ opacity: 0.75 }, { opacity: 1 }],
      { duration: 140, easing: 'ease-out' },
    );
    return () => animation?.cancel();
  }, [stageKey]);

  // Scan steps focus their input. For other steps, announce the changed panel.
  const previousStage = useRef({ mode, stageKey });
  useEffect(() => {
    const previous = previousStage.current;
    previousStage.current = { mode, stageKey };
    const stage = stageRef.current;
    if (previous.mode === mode && previous.stageKey !== stageKey && stage && !stage.contains(document.activeElement)) {
      stage.focus({ preventScroll: true });
    }
  }, [mode, stageKey]);
  const stageLabel = isConfirmed
    ? (mode === 'checkout' ? 'Borrow complete' : 'Return complete')
    : `Step ${step} of ${steps.length}: ${steps[step - 1].label}`;
  const showBack = step > 1 && !isConfirmed;
  const showReset = !isConfirmed && (reachedStep > 1 || isProcessing);

  const penalty = Number(pendingReturn?.fineAmount ?? 0);
  const handleConfirmClick = () => {
    if (mode === 'return' && penalty > 0) {
      setIsSettleModalOpen(true);
      return;
    }
    void confirmAction(false);
  };

  return (
    <div className={`${styles.workspace} mx-auto w-full min-w-0 max-w-5xl rounded-2xl border border-border/50 bg-card/50`}>
      <header ref={headerRef} className={`${styles.header} grid items-center gap-4 border-b border-border/50 px-3 py-3 sm:px-6 sm:py-4`}>
        <div role="group" aria-label="Circulation mode" className="app-toolbar-segments grid w-full max-w-xs grid-cols-2 justify-self-center">
          <Button
            type="button"
            variant={mode === 'checkout' ? 'default' : 'ghost'}
            className="app-toolbar-control"
            aria-pressed={mode === 'checkout'}
            aria-controls={stageId}
            disabled={isCommitting}
            onClick={() => handleSwitchMode('checkout')}
          >
            Borrow
          </Button>
          <Button
            type="button"
            variant={mode === 'return' ? 'default' : 'ghost'}
            className="app-toolbar-control"
            aria-pressed={mode === 'return'}
            aria-controls={stageId}
            disabled={isCommitting}
            onClick={() => handleSwitchMode('return')}
          >
            Return
          </Button>
        </div>

        <CirculationStepper
          steps={steps}
          currentStep={step}
          reachedStep={reachedStep}
          onStepClick={canNavigate ? goToStep : undefined}
        />
      </header>

      <div className="p-3 sm:p-6">
        <section id={stageId} ref={stageRef} tabIndex={-1} aria-label={stageLabel} className="outline-none">
          {isConfirmed ? (
            <SuccessStep 
              title={mode === 'checkout' ? 'Borrow Complete' : 'Return Complete'}
              message={mode === 'checkout'
                ? `${activeStudent?.fullName} borrowed “${pendingCheckout?.bookTitle}”.`
                : `${pendingReturn?.studentName} returned “${pendingReturn?.bookTitle}”.`}
              details={mode === 'checkout'
                ? [{ label: 'Return by', value: pendingCheckout?.dueDate ?? 'N/A' }]
                : penalty > 0 ? [{ label: 'Overdue penalty', value: `₱${penalty.toFixed(2)} · ${penaltyOutcome}` }] : []}
              nextLabel={mode === 'checkout' ? 'New borrow' : 'New return'}
              onReset={handleReset}
              reservationReady={reservationData.ready}
              reservedFor={reservationData.studentName}
            />
          ) : (step === 1 || (step === 2 && mode === 'checkout')) ? (
            <div key={`${mode}-${session}`}>
              {activeStudent && mode === 'checkout' && (
                <MemberPreview student={activeStudent} overrideReason={overrideReason} />
              )}

              {isBlockedPendingOverride ? (
                <BorrowingBlockPanel canOverride={canOverrideBlock} onOverride={setOverrideReason} onReset={handleReset} />
              ) : reviewingStudent ? (
                <div className="flex justify-end pt-6">
                  <Button
                    onClick={() => goToStep(2)}
                    className="rounded-lg px-8"
                  >
                    Continue
                  </Button>
                </div>
              ) : (
                <ScanStep
                  title={isCardStep ? 'Scan library card' : 'Scan item'}
                  description={
                    isCardStep ? 'Scan library card or enter number.'
                      : mode === 'return' ? 'Scan item QR code to begin.'
                        : `${activeStudent?.fullName} verified. Scan the QR on the physical item.`
                  }
                  label={isCardStep ? 'Card or Patron ID' : 'Item QR code'}
                  placeholder={isCardStep ? 'e.g. LIB-2026-A1B2C3D4' : 'e.g. QR-6010'}
                  hint={isCardStep
                    ? 'Scan the card, or type the card number or patron ID and press Enter.'
                    : 'Scan the QR label, or type its code or the accession number and press Enter.'}
                  error={error}
                  onEdit={clearError}
                  onScan={handleScan}
                  isProcessing={isProcessing}
                  actionLabel={step === 1 ? 'Process' : 'Verify'}
                />
              )}
            </div>
          ) : (
            <div key="review" className="space-y-8">
              {mode === 'checkout' ? (
                <ReviewStep
                  type="checkout"
                  studentName={activeStudent!.fullName}
                  studentId={activeStudent!.studentId}
                  copyCode={pendingCheckout!.bookQr}
                  bookTitle={pendingCheckout!.bookTitle}
                  dueDate={pendingCheckout!.dueDate}
                />
              ) : (
                <ReviewStep
                  type="return"
                  studentName={pendingReturn!.studentName}
                  copyCode={pendingReturn!.bookQr}
                  bookTitle={pendingReturn!.bookTitle}
                  dueDate={pendingReturn!.dueDate || 'N/A'}
                  borrowedAt={pendingReturn!.borrowedAt}
                  fineAmount={pendingReturn!.fineAmount}
                  overdueDays={pendingReturn!.overdueDays}
                />
              )}

              <BookConditionCheck
                stage={mode === 'checkout' ? 'borrow' : 'return'}
                value={bookCondition}
                onChange={setBookCondition}
                borrowCondition={mode === 'return' ? pendingReturn?.borrowCondition ?? null : undefined}
                disabled={isProcessing}
              />
              
              <div className="flex flex-wrap items-center gap-3 justify-end pt-6 border-t border-border/20">
                  {error && <p role="alert" className="mr-auto min-w-0 text-sm font-medium text-destructive">{error}</p>}
                  <Button 
                    onClick={handleConfirmClick} 
                    disabled={isProcessing || !isBookConditionComplete(bookCondition)}
                    className="rounded-lg px-8"
                  >
                    {isProcessing ? 'Finalizing...' : `Confirm ${mode === 'checkout' ? 'Borrow' : 'Return'}`}
                  </Button>
              </div>

              <FineSettlementDialog
                allowCondone={canOverrideBlock}
                open={isSettleModalOpen}
                onOpenChange={setIsSettleModalOpen}
                title="Overdue Penalty Settlement"
                description={
                  <>
                    This book is {count(pendingReturn?.overdueDays || 1, 'day')} overdue with a penalty of{' '}
                    <span className="font-bold text-destructive tabular-nums">
                      ₱{penalty.toFixed(2)}
                    </span>
                    {canOverrideBlock
                      ? '. Mark as Paid, Mark as Condoned, or return unpaid (Receivable) to settle later from Borrowing Logs.'
                      : '. Mark as Paid, or return unpaid (Receivable) to settle later from Borrowing Logs.'}
                  </>
                }
                fineAmount={penalty}
                isSubmitting={isProcessing}
                allowReturnOnly
                onReturnOnly={() => {
                  setIsSettleModalOpen(false);
                  setPenaltyOutcome('to pay later');
                  void confirmAction(false);
                }}
                onResolve={(resolution, remarks) => {
                  setIsSettleModalOpen(false);
                  setPenaltyOutcome(resolution === 'PAID' ? 'paid' : 'condoned');
                  void confirmAction(true, resolution, remarks);
                }}
              />
            </div>
          )}
        </section>
      </div>

      {(showBack || showReset) && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-border/50 px-3 py-1.5 sm:px-6">
          {showBack && (
            <Button
              type="button"
              variant="ghost"
              className="app-toolbar-control gap-1.5"
              disabled={!canNavigate}
              onClick={() => {
                goToStep(step - 1);
                headerRef.current?.scrollIntoView?.({ block: 'nearest' });
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Button>
          )}
          {showReset && (
            <Button
              type="button"
              variant="ghost"
              className="app-toolbar-control ml-auto gap-1.5 hover:bg-destructive/10 hover:text-destructive"
              disabled={isCommitting}
              onClick={() => {
                handleReset();
                headerRef.current?.scrollIntoView?.({ block: 'nearest' });
              }}
            >
              <RefreshCcw className="h-3.5 w-3.5" />
              Start over
            </Button>
          )}
        </footer>
      )}
    </div>
  );
}
