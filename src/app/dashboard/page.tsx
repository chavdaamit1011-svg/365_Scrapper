'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UserPlus,
  RefreshCw,
  Database,
  ShieldCheck,
  Target,
  Zap,
  Layers,
  Play,
  CheckCircle2,
} from 'lucide-react';
import { SpatialSidebar, NavTab } from '@/features/dashboard/components/SpatialSidebar';
import { UserListTable } from '@/features/users/components/UserListTable';
import { CreateUserModal } from '@/features/users/components/CreateUserModal';
import { TargetInputCard } from '@/features/targets/components/TargetInputCard';
import { BulkUploadModal } from '@/features/targets/components/BulkUploadModal';
import { TargetQueueTable } from '@/features/targets/components/TargetQueueTable';
import { TargetItem } from '@/features/targets/types/target.types';
import { CrawlerControlBar } from '@/features/crawler/components/CrawlerControlBar';
import { ScrapedResultsTable } from '@/features/crawler/components/ScrapedResultsTable';
import { useCrawlerController } from '@/features/crawler/hooks/useCrawlerController';
import { DorkingDashboard } from '@/features/dorking/components/DorkingDashboard';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { UserSummary } from '@/types';
import { getClientSession, saveClientSession, clearClientSession, logoutClientSession } from '@/lib/session';

export default function DashboardPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserSummary | null>(null);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('targets');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Target Scope Ingestion State
  const [targets, setTargets] = useState<TargetItem[]>([]);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);

  // View mode switcher: 'results' (Scraped Intelligence) vs 'queue' (Target Scope Queue)
  const [dataViewMode, setDataViewMode] = useState<'results' | 'queue'>('results');

  const getTargetsKey = useCallback(
    (uid?: string) => (uid ? `the_scrapper_targets_queue_${uid}` : 'the_scrapper_targets_queue'),
    []
  );
  const getExplicitKey = useCallback(
    (uid?: string) => (uid ? `the_scrapper_explicit_targets_${uid}` : 'the_scrapper_explicit_targets'),
    []
  );

  const handleTargetStatusChange = useCallback((targetId: string, newStatus: NonNullable<TargetItem['status']>) => {
    setTargets((prev) => {
      const storageKey = getTargetsKey(currentUser?.id);
      // If a target was cancelled/stopped, immediately remove it from the queue & storage
      if (newStatus === 'cancelled') {
        const updated = prev.filter((t) => t.id !== targetId);
        try {
          localStorage.setItem(storageKey, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      }

      const updated = prev.map((t) => (t.id === targetId ? { ...t, status: newStatus } : t));
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  }, [currentUser?.id, getTargetsKey]);

  const handleTargetsSync = useCallback((synced: TargetItem[]) => {
    if (Array.isArray(synced) && synced.length > 0) {
      setTargets(synced);
      try {
        localStorage.setItem(getTargetsKey(currentUser?.id), JSON.stringify(synced));
      } catch (e) {}
    }
  }, [currentUser?.id, getTargetsKey]);

  // Crawler Controller Hook (scoped to authenticated user)
  const crawler = useCrawlerController(targets, handleTargetStatusChange, handleTargetsSync, currentUser?.id);

  // Strictly pending targets waiting in line to be crawled
  const pendingTargets = useMemo(() => {
    return targets.filter((t) => !t.status || t.status === 'pending');
  }, [targets]);

  // Determine whether crawler workers are actively running, paused, or just completed
  const isAnyWorkerActive = crawler.status === 'RUNNING' || crawler.status === 'PAUSED' || crawler.status === 'COMPLETED';
  const isScrapingActive = crawler.status === 'RUNNING' || crawler.status === 'PAUSED';

  useEffect(() => {
    let active = true;

    const initAuthenticatedWorkspace = async () => {
      let verifiedUser: UserSummary | null = null;
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data?.user) {
            verifiedUser = json.data.user as UserSummary;
            saveClientSession(verifiedUser);
          }
        }
      } catch {
        verifiedUser = getClientSession();
      }

      if (!active) return;

      if (!verifiedUser) {
        clearClientSession();
        router.replace('/login');
        return;
      }

      setCurrentUser(verifiedUser);
      fetchUsers();

      // Hydrate targets from user-scoped localStorage if available
      try {
        const storageKey = getTargetsKey(verifiedUser.id);
        const stored = localStorage.getItem(storageKey);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            const seenIds = new Set<string>();
            const seenDomains = new Set<string>();
            const deduplicated: TargetItem[] = [];
            for (const item of parsed) {
              if (
                item &&
                item.id &&
                item.domain &&
                (!item.status || item.status === 'pending') &&
                !seenIds.has(item.id) &&
                !seenDomains.has(item.domain.toLowerCase())
              ) {
                seenIds.add(item.id);
                seenDomains.add(item.domain.toLowerCase());
                deduplicated.push(item);
              }
            }
            setTargets(deduplicated);
            try {
              localStorage.setItem(storageKey, JSON.stringify(deduplicated));
            } catch (e) {}
          }
        }
      } catch (e) {
        console.warn('Could not read cached target scope:', e);
      }
    };

    initAuthenticatedWorkspace();
    return () => {
      active = false;
    };
  }, [router, getTargetsKey]);

  // Automatically switch to 'results' tab when crawler starts
  useEffect(() => {
    if (crawler.status === 'RUNNING') {
      setDataViewMode('results');
    }
  }, [crawler.status]);

  // Ingested targets in queue are preserved until picked up or removed by user

  const fetchUsers = async () => {
    try {
      setIsLoadingUsers(true);
      const res = await fetch('/api/users');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setUsers(json.data);
      }
    } catch (err) {
      console.error('Failed to load users:', err);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const handleSyncAll = async () => {
    await Promise.all([
      fetchUsers(),
      crawler.refreshResults(),
    ]);
  };

  const handleLogout = async () => {
    await logoutClientSession();
    setTargets([]);
    setCurrentUser(null);
    router.replace('/login');
  };

  const handleUserCreated = (newUser: UserSummary) => {
    setUsers((prev) => [newUser, ...prev]);
  };

  const handleDeleteUser = async (userId: string) => {
    try {
      const res = await fetch(`/api/users/${userId}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        setUsers((prev) => prev.filter((u) => u.id !== userId));
      } else {
        alert(json.message || 'Could not delete user.');
      }
    } catch (err) {
      alert('Network error while deleting user.');
    }
  };

  // Target Ingestion Handlers - Autonomous Queue & Auto-Start Manager
  const handleAddTargets = (newItems: TargetItem[]) => {
    if (!newItems || newItems.length === 0) return;

    setTargets((prev) => {
      // Retain only currently active or pending targets in queue
      const cleanPrev = prev.filter(
        (p) => !p.status || p.status === 'pending' || (isScrapingActive && (p.status === 'crawling' || p.status === 'paused'))
      );
      const activeDomains = new Set(cleanPrev.map((p) => p.domain.toLowerCase()));
      const uniqueNew = newItems.filter(
        (item) => !activeDomains.has(item.domain.toLowerCase())
      );
      if (uniqueNew.length === 0) return prev;

      // FIFO Queue: Append new targets to the END of the queue
      const updated = [...cleanPrev, ...uniqueNew];
      try {
        localStorage.setItem(getTargetsKey(currentUser?.id), JSON.stringify(updated));

        // Persist explicit individual targets so they are never grouped into a TLD zone
        const explicitOnes = newItems
          .filter((i) => i.type !== 'tld_zone' && !i.domain.startsWith('.') && !i.domain.startsWith('*.'))
          .map((i) => i.domain.toLowerCase().trim());
        if (explicitOnes.length > 0) {
          const explicitKey = getExplicitKey(currentUser?.id);
          const prevStored = JSON.parse(localStorage.getItem(explicitKey) || '[]');
          const combined = Array.from(new Set([...prevStored, ...explicitOnes]));
          localStorage.setItem(explicitKey, JSON.stringify(combined));
        }
      } catch (e) {}

      // Autonomous Crawl Decision:
      // 1. If crawler is IDLE / COMPLETED / CANCELLED -> AUTO-START IMMEDIATELY!
      if (crawler.status !== 'RUNNING' && crawler.status !== 'PAUSED') {
        setTimeout(() => {
          crawler.startCrawler(updated);
        }, 80);
      } else {
        // 2. If crawler is ALREADY RUNNING -> Enqueue into the active execution pipeline
        crawler.enqueueTargets(uniqueNew);
      }

      return updated;
    });
  };

  const handleAddAndStart = (newItems: TargetItem[]) => {
    // Follows the same autonomous auto-start FIFO queue behavior
    handleAddTargets(newItems);
  };

  const handleRemoveTarget = (id: string) => {
    setTargets((prev) => {
      const updated = prev.filter((t) => t.id !== id);
      try {
        localStorage.setItem(getTargetsKey(currentUser?.id), JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  };

  const handleClearTargets = () => {
    const confirmed = confirm('Are you sure you want to clear all loaded targets from queue?');
    if (!confirmed) return;
    setTargets([]);
    try {
      localStorage.removeItem(getTargetsKey(currentUser?.id));
    } catch (e) {}
  };

  if (!currentUser) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 32, height: 32, border: '3px solid #0284c7', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.6s linear infinite' }} />
        <style jsx>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div
      className="dashboard-shell"
      style={{
        display: 'flex',
        height: '100vh',
        maxHeight: '100vh',
        overflow: 'hidden',
        padding: '20px',
        gap: '20px',
        boxSizing: 'border-box',
      }}
    >
      {/* Sleek Collapsible Sidebar (100% Fixed, Never Scrolls with Page) */}
      <SpatialSidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onLogout={handleLogout}
        currentUser={currentUser}
        isCollapsed={isSidebarCollapsed}
        setIsCollapsed={setIsSidebarCollapsed}
        targetsCount={pendingTargets.length}
      />

      {/* Main Content Area (Independent Smooth Scrolling) */}
      <main
        className="custom-main-scroll"
        style={{
          flex: 1,
          minWidth: 0,
          height: 'calc(100vh - 40px)',
          overflowY: 'auto',
          overflowX: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          paddingRight: '6px',
        }}
      >
        {/* Sleek Executive Top Header */}
        <Card style={{ padding: '16px 22px' }}>
          <div>
            <h1 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)', margin: 0, letterSpacing: '-0.3px' }}>
              Autonomous OSINT & Web Intelligence
            </h1>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0, marginTop: '2px' }}>
              Domain scope ingestion, certificate recon, deep web crawling & verified contact extraction.
            </p>
          </div>
        </Card>

        {/* Tab 1: Target Ingestion & Autonomous Crawler Engine */}
        {activeTab === 'targets' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Top Row: Full-Width Manual Target Scope Entry with In-Card Bulk Modal Button */}
            <TargetInputCard
              onAddTargets={handleAddTargets}
              existingTargets={targets}
              onAddAndStart={handleAddAndStart}
              onOpenBulkModal={() => setIsBulkModalOpen(true)}
              isCrawling={isScrapingActive}
            />

            {/* Bulk Upload Modal Dialog */}
            <BulkUploadModal
              isOpen={isBulkModalOpen}
              onClose={() => setIsBulkModalOpen(false)}
              onAddTargets={handleAddTargets}
              existingTargets={targets}
            />

            {/* Middle: Crawler Engine Command Center - ONLY VISIBLE WHEN WORKERS ARE ACTIVELY RUNNING */}
            <AnimatePresence>
              {isAnyWorkerActive && (
                <motion.div
                  initial={{ opacity: 0, height: 0, y: -10 }}
                  animate={{ opacity: 1, height: 'auto', y: 0 }}
                  exit={{ opacity: 0, height: 0, y: -10 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                >
                  <CrawlerControlBar
                    status={crawler.status}
                    stats={crawler.stats}
                    onStart={crawler.startCrawler}
                    onPause={crawler.pauseCrawler}
                    onResume={crawler.resumeCrawler}
                    onCancel={crawler.cancelCrawler}
                    onClear={() => {
                      setTargets([]);
                      crawler.clearResults();
                    }}
                    hasTargets={targets.length > 0}
                    hasResults={crawler.scrapedResults.length > 0}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Bottom Section Switcher: Scraped Intelligence Stream vs Target Queue Scope */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  background: '#f1f5f9',
                  padding: '4px',
                  borderRadius: '10px',
                  gap: '4px',
                  border: '1px solid #e2e8f0',
                  position: 'relative',
                }}
              >
                <button
                  type="button"
                  onClick={() => setDataViewMode('results')}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 18px',
                    borderRadius: '7px',
                    fontSize: '13px',
                    fontWeight: 600,
                    border: 'none',
                    cursor: 'pointer',
                    background: 'transparent',
                    color: dataViewMode === 'results' ? '#0284c7' : '#64748b',
                    outline: 'none',
                    zIndex: 1,
                    transition: 'color 0.2s ease',
                  }}
                >
                  {dataViewMode === 'results' && (
                    <motion.div
                      layoutId="activeViewTabPill"
                      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: '#ffffff',
                        borderRadius: '7px',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.04)',
                        zIndex: -1,
                      }}
                    />
                  )}
                  <Zap size={15} color={dataViewMode === 'results' ? '#0284c7' : '#64748b'} />
                  <span>Scraped Intelligence ({crawler.scrapedResults.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDataViewMode('queue')}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 18px',
                    borderRadius: '7px',
                    fontSize: '13px',
                    fontWeight: 600,
                    border: 'none',
                    cursor: 'pointer',
                    background: 'transparent',
                    color: dataViewMode === 'queue' ? '#0284c7' : '#64748b',
                    outline: 'none',
                    zIndex: 1,
                    transition: 'color 0.2s ease',
                  }}
                >
                  {dataViewMode === 'queue' && (
                    <motion.div
                      layoutId="activeViewTabPill"
                      transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: '#ffffff',
                        borderRadius: '7px',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.04)',
                        zIndex: -1,
                      }}
                    />
                  )}
                  <Layers size={15} color={dataViewMode === 'queue' ? '#0284c7' : '#64748b'} />
                  <span>Target Scope Queue ({pendingTargets.length})</span>
                </button>
              </div>

              {/* Start Crawler Trigger & Status Pill */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {crawler.status === 'COMPLETED' && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#15803d',
                      background: '#dcfce7',
                      padding: '6px 12px',
                      borderRadius: '8px',
                      border: '1px solid #bbf7d0',
                    }}
                  >
                    <CheckCircle2 size={13} strokeWidth={2.5} />
                    Crawl Completed ({crawler.stats.processedTargets} targets)
                  </span>
                )}

                {!isScrapingActive && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => crawler.startCrawler()}
                    disabled={pendingTargets.length === 0}
                    leftIcon={<Play size={14} fill="currentColor" />}
                  >
                    Start Crawler ({pendingTargets.length} Scope)
                  </Button>
                )}
              </div>
            </div>

            {/* Animated View Mode Transition: Scraped Intelligence Table vs Ingested Target Queue */}
            <AnimatePresence mode="wait">
              {dataViewMode === 'results' ? (
                <motion.div
                  key="results-view"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                >
                  <ScrapedResultsTable
                    records={crawler.scrapedResults}
                    targets={targets}
                    isCrawling={crawler.status === 'RUNNING'}
                    activeTargetDomain={crawler.stats.currentTargetName || undefined}
                    activeWorkers={crawler.stats.activeWorkersList}
                    activeTargetResult={{
                      subdomains: crawler.stats.activeTargetSubdomains ?? 0,
                      emails: crawler.stats.activeTargetEmails ?? 0,
                      phones: crawler.stats.activeTargetPhones ?? 0,
                      pages: crawler.stats.activeTargetPages ?? 0,
                    }}
                    activeCycle={crawler.cycleCount}
                    userId={currentUser.id}
                    onClearResults={async () => {
                      setTargets([]);
                      await crawler.clearResults();
                    }}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="queue-view"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                >
                  <TargetQueueTable
                    targets={pendingTargets}
                    activeTarget={targets.find((t) => t.status === 'crawling') || null}
                    onRemoveTarget={handleRemoveTarget}
                    onClearAll={handleClearTargets}
                    onStartCrawler={() => crawler.startCrawler()}
                    isCrawling={isScrapingActive}
                    cycleCount={crawler.stats.cycleCount || 1}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Tab 2: Dorking Engine (Search Engine Reconnaissance) */}
        {activeTab === 'dorking' && <DorkingDashboard />}

        {/* Tab 3: Authorized System Operators (IAM) */}
        {activeTab === 'settings' && (
          <div>
            <Card style={{ padding: '24px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '14px',
                  marginBottom: '20px',
                  paddingBottom: '16px',
                  borderBottom: '1px solid #f1f5f9',
                }}
              >
                <div>
                  <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', letterSpacing: '-0.3px', margin: 0 }}>
                    Authorized System Operators (IAM)
                  </h2>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', marginTop: '4px', margin: 0 }}>
                    Manage operator credentials and permissions ({users.length}/2 accounts active).
                  </p>
                </div>

                {currentUser.role === 'admin' && (
                  <Button
                    variant="primary"
                    size="md"
                    disabled={users.length >= 2}
                    onClick={() => setIsCreateModalOpen(true)}
                    leftIcon={<UserPlus size={15} />}
                  >
                    {users.length >= 2 ? 'Max 2 Users Reached' : '+ Create New User'}
                  </Button>
                )}
              </div>

              {/* Real Operators Table */}
              <UserListTable
                users={users}
                onDeleteUser={handleDeleteUser}
                currentUserId={currentUser.id}
              />
            </Card>
          </div>
        )}
      </main>

      {/* Modal for Creating New Operator with Strict Validations */}
      <CreateUserModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onUserCreated={handleUserCreated}
      />
    </div>
  );
}
