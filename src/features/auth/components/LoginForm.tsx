'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { User, Lock, ArrowRight } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { validateUsername, validatePhoneNumber, validateEmail } from '@/lib/validations';
import { saveClientSession } from '@/lib/session';
import { UserSummary } from '@/types';

interface LoginFormProps {
  onSuccess: (user: UserSummary) => void;
}

export const LoginForm: React.FC<LoginFormProps> = ({ onSuccess }) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isSignedIn) return;
    setError(null);

    const trimmed = identifier.trim();
    if (!trimmed) {
      setError('Please enter your Username, Email, or Phone number.');
      return;
    }

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    // Auto-detect identifier type: Email vs Phone vs Username
    if (trimmed.includes('@')) {
      const emailCheck = validateEmail(trimmed);
      if (!emailCheck.isValid) {
        setError(emailCheck.error || 'Invalid email address format.');
        return;
      }
    } else if (/^[\d\s\-+()]+$/.test(trimmed)) {
      const phoneCheck = validatePhoneNumber(trimmed);
      if (!phoneCheck.isValid) {
        setError(phoneCheck.error || 'Invalid phone number format.');
        return;
      }
    } else {
      const userCheck = validateUsername(trimmed);
      if (!userCheck.isValid) {
        setError(userCheck.error || 'Invalid username format.');
        return;
      }
    }

    try {
      setIsLoading(true);
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier: trimmed, password }),
      });

      const json = await res.json();

      if (!res.ok || !json.success || !json.data?.user) {
        setError(json.message || 'Login failed. Please verify your credentials.');
        return;
      }

      saveClientSession(json.data.user, json.data.token);
      setIsSignedIn(true);
      onSuccess(json.data.user);
    } catch {
      setError('Failed to reach server. Please check your network connection.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <Input
        label="Username, Email, or Phone"
        placeholder="Enter username, email, or phone number"
        value={identifier}
        onChange={(e) => {
          setIdentifier(e.target.value);
          if (error) setError(null);
        }}
        leftIcon={<User size={18} />}
        autoComplete="off"
        autoFocus
      />

      <Input
        label="Password"
        placeholder="Enter your password"
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          if (error) setError(null);
        }}
        isPassword
        leftIcon={<Lock size={18} />}
        autoComplete="new-password"
      />

      {error && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          style={{
            background: '#fff1f2',
            border: '1px solid #fecdd3',
            color: '#be123c',
            padding: '10px 14px',
            borderRadius: '10px',
            fontSize: '13px',
            lineHeight: 1.4,
          }}
        >
          {error}
        </motion.div>
      )}

      <Button
        type="submit"
        variant="primary"
        size="lg"
        fullWidth
        isLoading={isLoading || isSignedIn}
        disabled={isSignedIn}
        rightIcon={<ArrowRight size={18} />}
      >
        {isSignedIn ? 'Entering Dashboard...' : 'Sign In'}
      </Button>
    </form>
  );
};
