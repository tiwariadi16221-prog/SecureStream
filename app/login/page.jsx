"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Mail, Lock, User, ArrowRight, KeyRound } from "lucide-react";
import { useAuth } from "@/components/AuthContext";

const DEMO_ACCOUNTS = [
  {
    label: "Admin Operator",
    email: "admin@securestream.io",
    pass: "Admin@123",
    role: "admin",
  },
  {
    label: "Broadcaster",
    email: "broadcaster@securestream.io",
    pass: "Stream@123",
    role: "broadcaster",
  },
  {
    label: "Viewer Client",
    email: "viewer@securestream.io",
    pass: "Viewer@123",
    role: "viewer",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("viewer");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      let res;
      if (mode === "login") {
        res = await login(email, password);
      } else {
        res = await register({ username, email, password, role });
      }
      const userRole = res?.user?.role;
      if (userRole === "admin") router.push("/admin");
      else if (userRole === "broadcaster") router.push("/broadcaster");
      else router.push("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function quickFillAndLogin(acc) {
    setMode("login");
    setEmail(acc.email);
    setPassword(acc.pass);
    setError("");
    setBusy(true);
    try {
      const res = await login(acc.email, acc.pass);
      if (res?.user?.role === "admin") router.push("/admin");
      else if (res?.user?.role === "broadcaster") router.push("/broadcaster");
      else router.push("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto mt-4 grid max-w-4xl gap-6 md:mt-8 md:grid-cols-5">
      {/* Left Auth Form */}
      <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-md sm:p-6 md:col-span-3">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#022F56] text-[#59CA93] shadow-sm">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[#022F56]">
              {mode === "login" ? "Sign in to SecureStream" : "Create SecureStream Account"}
            </h1>
            <p className="text-xs font-medium text-slate-600">
              Email &amp; password JWT authentication (HS256) for encrypted HLS playback &amp; governance
            </p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl border border-slate-300 bg-[#F4F7FA] p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`rounded-lg py-2 transition ${
              mode === "login"
                ? "bg-[#022F56] text-white shadow-sm"
                : "text-[#022F56] hover:bg-white"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
            }}
            className={`rounded-lg py-2 transition ${
              mode === "register"
                ? "bg-[#022F56] text-white shadow-sm"
                : "text-[#022F56] hover:bg-white"
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#022F56]">Username</label>
              <div className="relative">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Adarsh"
                  className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] py-2 pl-9 pr-3 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#022F56]">Email Address</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@securestream.io"
                className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] py-2 pl-9 pr-3 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#022F56]">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] py-2 pl-9 pr-3 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
              />
            </div>
          </div>

          {mode === "register" && (
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#022F56]">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] px-3 py-2 text-sm font-medium text-[#022F56] outline-none focus:border-[#022F56] focus:bg-white"
              >
                <option value="viewer">Viewer (Authenticated AES-128 Playback)</option>
                <option value="broadcaster">Broadcaster (RTMP Stream Key + Ingest)</option>
                <option value="admin">Admin (Multi-Stream Grid + Agentic AI)</option>
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#022F56] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#064378] disabled:opacity-50"
          >
            <span>{busy ? "Authenticating..." : mode === "login" ? "Sign In" : "Create Account"}</span>
            <ArrowRight className="h-4 w-4 text-[#59CA93]" />
          </button>
        </form>
      </div>

      {/* Right Demo Accounts Panel */}
      <div className="rounded-2xl border border-slate-300 bg-white p-5 shadow-md sm:p-6 md:col-span-2">
        <div className="mb-3 flex items-center gap-2 text-[#022F56]">
          <KeyRound className="h-4 w-4 text-[#022F56]" />
          <h2 className="text-sm font-extrabold">Demo Role Credentials</h2>
        </div>
        <p className="mb-4 text-xs font-medium leading-relaxed text-slate-600">
          Use standard email &amp; password on the left, or click any role card below to issue an
          HS256 JWT immediately:
        </p>

        <div className="space-y-3">
          {DEMO_ACCOUNTS.map((acc) => (
            <button
              key={acc.email}
              type="button"
              disabled={busy}
              onClick={() => quickFillAndLogin(acc)}
              className="w-full rounded-xl border border-slate-300 bg-[#F4F7FA] p-3 text-left transition hover:border-[#022F56] hover:bg-[#59CA93]/15"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#022F56]">{acc.label}</span>
                <span className="rounded-md bg-[#59CA93] px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase text-[#022F56]">
                  {acc.role}
                </span>
              </div>
              <div className="mt-1 font-mono text-[11px] font-semibold text-slate-700">
                {acc.email}
              </div>
              <div className="font-mono text-[11px] text-slate-600">Password: {acc.pass}</div>
            </button>
          ))}
        </div>

        <div className="mt-5 rounded-xl border border-[#59CA93] bg-[#59CA93]/20 p-3 text-[11px] font-semibold text-[#022F56]">
          Isolated in MongoDB <span className="font-mono font-extrabold">securestream_db</span>{" "}
          (existing cluster databases remain untouched).
        </div>
      </div>
    </div>
  );
}
