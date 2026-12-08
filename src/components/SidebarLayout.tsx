import React, { useState } from 'react';
import { Bell, LogOut, Menu, Repeat, ShieldCheck, X } from 'lucide-react';
import { UserProfile } from '../types';
import { getEffectiveRoles } from '../utils/roleAuth';
import { AppLogo } from './AppLogo';

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

interface SidebarLayoutProps {
  profile: UserProfile;
  navItems: SidebarNavItem[];
  activePage: string;
  onSelectPage: (pageId: string) => void;
  pageTitle: string;
  pageSubtitle?: string;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onOpenRoleSwitch?: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function SidebarLayout({
  profile,
  navItems,
  activePage,
  onSelectPage,
  pageTitle,
  pageSubtitle,
  unreadNotifications,
  onOpenNotifications,
  onOpenRoleSwitch,
  onSignOut,
  children,
}: SidebarLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const roleLabel =
    profile.role === 'admin'
      ? 'Administrator'
      : profile.role === 'ngo'
        ? 'NGO Partner'
        : 'Food Donor';

  const effectiveRoles = getEffectiveRoles(profile);
  const canSwitchRole = effectiveRoles.length > 1 && Boolean(onOpenRoleSwitch);

  const initials = (profile.displayName || 'FB')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  function handleNavClick(id: string) {
    onSelectPage(id);
    setMobileMenuOpen(false);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full glass-panel border-y-0 border-l-0 px-5 py-6">
      {/* Brand Mark */}
      <div className="flex items-center justify-between gap-2 pb-5 border-b border-white/60">
        <button
          type="button"
          onClick={() => handleNavClick(navItems[0]?.id || 'dashboard')}
          className="flex items-center gap-2.5 font-display text-xl font-extrabold tracking-tight text-[#1F1D1A] cursor-pointer whitespace-nowrap"
        >
          <AppLogo variant="badge" className="w-10 h-10 rounded-xl" />
          <span>FoodBridge</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-[#1F1D1A] hover:bg-white/50 rounded-xl cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Frosted Glass Profile Block */}
      <div className="mt-5 glass-card rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center gap-3">
          {profile.photoUrl ? (
            <img
              src={profile.photoUrl}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-white/80 shadow-sm shrink-0 bg-white"
            />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FCF69E] to-[#F3A06E] border border-white/80 shadow-sm flex items-center justify-center font-display text-sm font-extrabold text-[#1F1D1A] shrink-0">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-[#1F1D1A] truncate">
              {profile.displayName}
            </div>
            <div className="text-xs text-[#5D554A] truncate">
              {profile.organizationName}
            </div>
          </div>
        </div>
        <div className="pt-2.5 border-t border-white/60 flex items-center justify-between text-xs">
          <span className="font-semibold text-[#1F1D1A]">{roleLabel}</span>
          <span className="text-[#5D554A] truncate max-w-[110px]">{profile.city}</span>
        </div>
        {profile.role === 'ngo' && (
          <div className="text-[11px] font-semibold flex items-center gap-1.5 pt-0.5">
            <ShieldCheck
              className={`w-3.5 h-3.5 ${
                profile.verificationStatus === 'verified'
                  ? 'text-emerald-700'
                  : profile.verificationStatus === 'rejected'
                    ? 'text-red-700'
                    : 'text-[#B85B14]'
              }`}
            />
            <span
              className={
                profile.verificationStatus === 'verified'
                  ? 'text-emerald-700'
                  : profile.verificationStatus === 'rejected'
                    ? 'text-red-700'
                    : 'text-[#B85B14]'
              }
            >
              {profile.verificationStatus === 'verified'
                ? 'Verified NGO'
                : profile.verificationStatus === 'rejected'
                  ? 'Verification Declined'
                  : 'Pending Verification'}
            </span>
          </div>
        )}
        {canSwitchRole && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenRoleSwitch?.();
            }}
            className="w-full mt-1 py-1.5 px-2.5 bg-white/75 hover:bg-white border border-white/90 rounded-xl text-[11px] font-semibold text-[#1F1D1A] flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Repeat className="w-3 h-3 text-[#EB8B3E]" />
            <span>Switch Role Account</span>
          </button>
        )}
      </div>

      {/* Side Page Switcher Directly Below Profile */}
      <nav aria-label="Workspace navigation" className="mt-5 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {navItems.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white shadow-[0_6px_18px_rgba(235,139,62,0.3)]'
                  : 'text-[#3D372F] hover:bg-white/65 hover:text-[#1F1D1A]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`tabular-nums font-mono text-xs px-2 py-0.5 rounded-lg font-bold ${
                    isActive
                      ? 'bg-white/25 text-white'
                      : 'bg-white/80 text-[#B85B14] border border-white/90'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sign Out at Bottom of Sidebar */}
      <div className="pt-4 mt-4 border-t border-white/60">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white/70 hover:bg-white border border-white/85 text-[#1F1D1A] text-sm font-semibold rounded-xl shadow-xs transition-all cursor-pointer"
        >
          <LogOut className="w-4 h-4 text-[#EB8B3E]" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex text-[#1F1D1A] relative overflow-x-hidden">
      {/* Ambient Floating Refraction Orbs */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#FCF69E]/55 blur-3xl" />
        <div className="absolute top-16 right-8 w-80 h-80 rounded-full bg-[#F3A06E]/35 blur-3xl" />
        <div className="absolute bottom-8 left-1/3 w-96 h-96 rounded-full bg-[#56C2DF]/22 blur-3xl" />
      </div>

      {/* Desktop Fixed-Width Frosted Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 sticky top-0 h-screen z-20">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Frosted Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1F1D1A]/35 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Glass Contextual Header */}
        <header className="sticky top-0 z-20 glass-panel border-x-0 border-t-0 px-5 sm:px-8 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl bg-white/75 border border-white/85 text-[#1F1D1A] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#1F1D1A] truncate">
                {pageTitle}
              </h1>
              {pageSubtitle && (
                <p className="text-xs text-[#5D554A] truncate hidden sm:block mt-0.5">
                  {pageSubtitle}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Notifications"
            className="px-3.5 py-2 rounded-xl bg-white/75 hover:bg-white border border-white/90 shadow-xs text-xs font-semibold text-[#1F1D1A] flex items-center gap-2 whitespace-nowrap shrink-0 transition-all cursor-pointer"
          >
            <span className="w-6 h-6 rounded-lg bg-[#FBEAD9] flex items-center justify-center shrink-0">
              <Bell className="w-3.5 h-3.5 text-[#EB8B3E]" />
            </span>
            <span>Notifications</span>
            {unreadNotifications > 0 && (
              <span className="tabular-nums font-mono font-bold text-[#EB8B3E]">
                ({unreadNotifications})
              </span>
            )}
          </button>
        </header>

        {/* Generous Breathing Space Content Container */}
        <main className="flex-1 px-5 sm:px-8 lg:px-10 py-8 max-w-6xl w-full mx-auto">
          {children}
        </main>

        <footer className="glass-panel border-x-0 border-b-0 px-6 py-4 text-center text-xs text-[#5D554A]">
          <span className="font-semibold text-[#1F1D1A]">FoodBridge</span> · Bridging the Gap Between Surplus Food and Empty Plates · For Queries Mailto{' '}
          <a href="mailto:support@foodbridge.org" className="underline hover:text-[#1F1D1A]">
            support@foodbridge.org
          </a>
        </footer>
      </div>
    </div>
  );
}
