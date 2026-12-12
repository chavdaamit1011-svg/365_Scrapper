'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Radar } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { LoginForm } from '@/features/auth/components/LoginForm';
import { RegisterForm } from '@/features/auth/components/RegisterForm';
import { OtpVerification } from '@/features/auth/components/OtpVerification';
import { IpStreamBackground } from '@/components/network/IpStreamBackground';
import { UserSummary } from '@/types';
import { getClientSession, saveClientSession, clearClientSession } from '@/lib/session';

export default function LoginPage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    const verifyExistingSession = async () => {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (active && json.success && json.data?.user) {
            saveClientSession(json.data.user);
            router.replace('/dashboard');
            return;
          }
        }
        if (getClientSession()) {
          clearClientSession();
        }
      } catch {}
    };
    verifyExistingSession();
    return () => {
      active = false;
    };
  }, [router]);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [authData, setAuthData] = useState<{
    userId: string;
    email: string;
    maskedEmail: string;
    expirySeconds: number;
    devPreviewOtp?: string;
  } | null>(null);

  const handleLoginSuccess = (data: {
    userId: string;
    email: string;
    maskedEmail: string;
    expirySeconds: number;
    devPreviewOtp?: string;
  }) => {
    setAuthData(data);
    setStep('otp');
  };

  const handleOtpSuccess = (user: UserSummary) => {
    router.push('/dashboard');
  };

  return (
    <>
      <IpStreamBackground />
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
      <div style={{ width: '100%', maxWidth: '440px' }}>
        {/* Clean Modern Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: '22px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '48px',
              height: '48px',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
              color: '#ffffff',
              boxShadow: '0 6px 18px rgba(2, 132, 199, 0.3)',
              marginBottom: '12px',
            }}
          >
            <Radar size={26} strokeWidth={2.2} />
          </div>

          <h1
            style={{
              fontSize: '26px',
              fontWeight: 800,
              color: 'var(--text-main)',
              letterSpacing: '-0.6px',
              margin: 0,
            }}
          >
            The Scrapper
          </h1>
        </div>

        {/* Clean Professional Login Card (No Playful Wobbly Tilt) */}
        <Card style={{ padding: '30px' }}>
          <AnimatePresence mode="wait">
            {step === 'credentials' ? (
              <motion.div
                key="credentials"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                <div style={{ display: 'flex', gap: '6px', marginBottom: '18px', background: '#f1f5f9', padding: '4px', borderRadius: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setAuthMode('login')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: authMode === 'login' ? 700 : 500,
                      background: authMode === 'login' ? '#ffffff' : 'transparent',
                      color: authMode === 'login' ? '#0284c7' : 'var(--text-muted)',
                      boxShadow: authMode === 'login' ? '0 1px 4px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('register')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: authMode === 'register' ? 700 : 500,
                      background: authMode === 'register' ? '#ffffff' : 'transparent',
                      color: authMode === 'register' ? '#0284c7' : 'var(--text-muted)',
                      boxShadow: authMode === 'register' ? '0 1px 4px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    Create Account
                  </button>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)' }}>
                    {authMode === 'login' ? 'Operator Authorization' : 'Create Operator Account'}
                  </h2>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {authMode === 'login'
                      ? 'Enter authorized username or phone number to sign in'
                      : 'Register a new account with isolated workspace & data'}
                  </p>
                </div>

                {authMode === 'login' ? (
                  <LoginForm onSuccess={handleLoginSuccess} />
                ) : (
                  <RegisterForm onSuccess={handleLoginSuccess} />
                )}
              </motion.div>
            ) : (
              <motion.div
                key="otp"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
              >
                {authData && (
                  <OtpVerification
                    email={authData.email}
                    maskedEmail={authData.maskedEmail}
                    initialExpirySeconds={authData.expirySeconds}
                    devPreviewOtp={authData.devPreviewOtp}
                    onSuccess={handleOtpSuccess}
                    onBack={() => setStep('credentials')}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </Card>
      </div>
    </div>
    </>
  );
}
