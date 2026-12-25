'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, GraduationCap, Loader2, ShieldCheck, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { ROLE_LABELS } from '@/components/common/RoleBadge';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/action-error';
import { DEMO_ACCOUNTS } from '@/lib/demo/accounts';

// Only labels and emails live in the browser. Passwords stay on the server (/api/demo-login).
const DEMO_ICONS = { super_admin: ShieldCheck, librarian: BookOpen, library_staff: UserCheck, patron: GraduationCap };
const DEMO_BUTTONS = DEMO_ACCOUNTS.map(({ label, email, role }) => ({ label: ROLE_LABELS[role] || label, email, icon: DEMO_ICONS[role] }));

export function DemoAccess({ demoLoginUrl }: { demoLoginUrl?: string }) {
  const [loadingEmail, setLoadingEmail] = useState<string | null>(null);
  const router = useRouter();

  const signInDemo = async (email: string) => {
    if (loadingEmail) return;
    setLoadingEmail(email);
    try {
      const res = await fetch('/api/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Demo sign-in is unavailable');
      }
      toast.success('Successfully logged in!');
      router.push('/dashboard');
      router.refresh();
    } catch (error: unknown) {
      toast.error(errorText(error, 'Demo sign-in failed'));
      setLoadingEmail(null);
    }
  };

  const demoButtons = DEMO_BUTTONS.map((item) => {
    const Icon = item.icon;
    const isThisLoading = loadingEmail === item.email;
    return (
      <Button
        key={item.email}
        type={demoLoginUrl ? 'submit' : 'button'}
        name={demoLoginUrl ? 'email' : undefined}
        value={demoLoginUrl ? item.email : undefined}
        variant="outline"
        className="h-11 justify-start gap-2.5 px-3.5 text-xs font-medium text-foreground"
        onClick={demoLoginUrl ? undefined : () => signInDemo(item.email)}
        disabled={loadingEmail !== null}
      >
        {isThisLoading ? <Loader2 className="animate-spin" /> : <Icon />}
        <span className="truncate">{isThisLoading ? 'Signing in...' : item.label}</span>
      </Button>
    );
  });

  if (demoLoginUrl) {
    return <form method="post" action={demoLoginUrl} className="grid grid-cols-1 min-[20rem]:grid-cols-2 gap-3">{demoButtons}</form>;
  }

  return <div className="grid grid-cols-1 min-[20rem]:grid-cols-2 gap-3">{demoButtons}</div>;
}
