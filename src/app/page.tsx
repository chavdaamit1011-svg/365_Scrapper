'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getClientSession } from '@/lib/session';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((res) => {
        if (!active) return;
        if (res.ok) {
          router.replace('/dashboard');
        } else {
          router.replace('/login');
        }
      })
      .catch(() => {
        if (!active) return;
        const session = getClientSession();
        router.replace(session ? '/dashboard' : '/login');
      });
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: 32,
          height: 32,
          border: '3px solid rgba(2, 132, 199, 0.2)',
          borderTopColor: '#0284c7',
          borderRadius: '50%',
          animation: 'spin 0.6s linear infinite',
        }}
      />
      <style jsx>{`
        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}

