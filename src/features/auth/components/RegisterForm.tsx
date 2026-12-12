'use client';

import React, { useState } from 'react';
import { User, Phone, Mail, Lock, UserPlus } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { PasswordRulesMeter } from './PasswordRulesMeter';
import {
  validateUsername,
  validatePhoneNumber,
  validateEmail,
  validatePassword,
} from '@/lib/validations';

interface RegisterFormProps {
  onSuccess: (data: {
    userId: string;
    email: string;
    maskedEmail: string;
    expirySeconds: number;
    devPreviewOtp?: string;
  }) => void;
}

export const RegisterForm: React.FC<RegisterFormProps> = ({ onSuccess }) => {
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const uCheck = validateUsername(username);
    if (!uCheck.isValid) {
      setError(uCheck.error || 'Invalid username.');
      return;
    }
    const pCheck = validatePhoneNumber(phoneNumber);
    if (!pCheck.isValid) {
      setError(pCheck.error || 'Invalid phone number.');
      return;
    }
    const eCheck = validateEmail(email);
    if (!eCheck.isValid) {
      setError(eCheck.error || 'Invalid email address.');
      return;
    }
    const pwCheck = validatePassword(password);
    if (!pwCheck.isValid) {
      setError(pwCheck.errors.join(' '));
      return;
    }

    try {
      setIsLoading(true);
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, phoneNumber, email, password }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.message || 'Registration failed.');
        return;
      }

      onSuccess(json.data);
    } catch {
      setError('Failed to reach server. Please check your network connection.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <Input
        label="Username"
        placeholder="e.g., amit_recon"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        leftIcon={<User size={15} />}
        required
      />
      <Input
        label="Phone Number"
        placeholder="e.g., 9876543210"
        value={phoneNumber}
        onChange={(e) => setPhoneNumber(e.target.value)}
        leftIcon={<Phone size={15} />}
        required
      />
      <Input
        label="Email Address"
        type="email"
        placeholder="e.g., amit@example.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        leftIcon={<Mail size={15} />}
        required
      />
      <Input
        label="Password"
        type="password"
        placeholder="Strong password (8+ chars)"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        leftIcon={<Lock size={15} />}
        required
      />

      {password && <PasswordRulesMeter password={password} />}

      {error && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '8px',
            background: '#fff1f2',
            border: '1px solid #fecdd3',
            color: '#e11d48',
            fontSize: '12.5px',
            fontWeight: 600,
          }}
        >
          {error}
        </div>
      )}

      <Button
        type="submit"
        variant="primary"
        size="lg"
        isLoading={isLoading}
        rightIcon={<UserPlus size={16} />}
        style={{ width: '100%', marginTop: '4px' }}
      >
        Create Account &amp; Send OTP
      </Button>
    </form>
  );
};
