"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ShieldCheck,
  Radio,
  Tv,
  LayoutGrid,
  ShieldAlert,
  LogIn,
  LogOut,
  User,
  Menu,
  X,
} from "lucide-react";
import { useAuth } from "./AuthContext";

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { href: "/", label: "Viewer Portal", icon: Tv },
    { href: "/broadcaster", label: "Broadcaster Studio", icon: Radio },
    { href: "/admin", label: "Admin Grid & AI", icon: LayoutGrid },
    { href: "/security", label: "Security & Benchmarks", icon: ShieldAlert },
  ];

  async function handleLogout() {
    setMobileOpen(false);
    await logout();
    router.push("/login");
  }

  return (
    <header className="sticky top-0 z-40 border-b-2 border-[#022F56]/15 bg-white/95 shadow-sm backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-3 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#022F56] text-[#59CA93] shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-extrabold tracking-tight text-[#022F56]">
                SecureStream
              </span>
              <span className="hidden rounded-md bg-[#59CA93] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#022F56] sm:inline-block">
                AES-128 HLS
              </span>
            </div>
            <p className="hidden text-[11px] font-medium text-slate-600 lg:block">
              Cryptographic Live Streaming &amp; AI Telemetry
            </p>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-1.5 md:flex">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#022F56] text-white shadow-sm"
                    : "text-[#022F56] hover:bg-[#59CA93]/25"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? "text-[#59CA93]" : "text-[#022F56]"}`} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Auth & Mobile Toggle */}
        <div className="flex items-center gap-2">
          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-lg border border-[#022F56]/20 bg-[#F4F7FA] px-2.5 py-1.5 text-xs xl:flex">
                <User className="h-3.5 w-3.5 text-[#022F56]" />
                <span className="font-semibold text-[#022F56]">{user.email}</span>
                <span className="rounded bg-[#59CA93] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#022F56]">
                  {user.role}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="hidden items-center gap-1.5 rounded-lg border border-[#022F56]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#022F56] transition hover:border-red-600 hover:bg-red-50 hover:text-red-700 sm:flex"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="flex items-center gap-1.5 rounded-lg bg-[#022F56] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#064378]"
            >
              <LogIn className="h-3.5 w-3.5 text-[#59CA93]" />
              <span>Sign In</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label="Toggle navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#022F56]/20 bg-white text-[#022F56] hover:bg-[#59CA93]/20 md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold ${
                    active ? "bg-[#022F56] text-white" : "text-[#022F56] hover:bg-[#59CA93]/20"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-[#59CA93]" : "text-[#022F56]"}`} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
          {user && (
            <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3">
              <div className="text-xs">
                <div className="font-semibold text-[#022F56]">{user.email}</div>
                <span className="mt-0.5 inline-block rounded bg-[#59CA93] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#022F56]">
                  {user.role}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
