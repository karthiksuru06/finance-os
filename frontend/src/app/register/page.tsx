"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { oauthApi, earlyAccessApi, extractErrorMessage } from "@/lib/api";
import { LoadingSpinner } from "@/components";
import toast from "react-hot-toast";
import Link from "next/link";
import { FiShield } from "react-icons/fi";

function RegisterInner() {
    const [form, setForm] = useState({ email: "", username: "", password: "", full_name: "" });
    const [loading, setLoading] = useState(false);
    const [providers, setProviders] = useState<string[]>([]);
    const { register, user, isLoading } = useAuth();
    const router = useRouter();
    const searchParams = useSearchParams();

    // Invite token from URL
    const inviteToken = searchParams.get("token");
    const [tokenValid, setTokenValid] = useState<boolean | null>(null);
    const [tokenError, setTokenError] = useState<string | null>(null);

    // Redirect already logged-in users to dashboard
    useEffect(() => {
        if (!isLoading && user) router.replace("/dashboard");
    }, [user, isLoading, router]);

    // Validate invite token on mount
    useEffect(() => {
        if (!inviteToken) {
            setTokenValid(false);
            return;
        }

        earlyAccessApi
            .validateInvite(inviteToken)
            .then((res) => {
                setTokenValid(true);
                // Pre-fill form from invite data
                setForm((prev) => ({
                    ...prev,
                    email: res.data.email || prev.email,
                    full_name: res.data.full_name || prev.full_name,
                }));
            })
            .catch((err) => {
                setTokenValid(false);
                setTokenError(extractErrorMessage(err, "Invalid or expired invitation link."));
            });
    }, [inviteToken]);

    useEffect(() => {
        // Always offer Google + Microsoft alongside whatever the backend
        // confirms; backend gracefully fails if creds aren't configured.
        oauthApi
            .getProviders()
            .then((res) => {
                const merged = Array.from(
                    new Set([...res.data.providers, "google", "microsoft"])
                );
                setProviders(merged);
            })
            .catch(() => setProviders(["local", "google", "microsoft"]));
    }, []);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) =>
        setForm({ ...form, [e.target.name]: e.target.value });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (form.password.length < 8) { toast.error("Password must be at least 8 characters"); return; }
        if (form.password.length > 128) { toast.error("Password must be at most 128 characters"); return; }
        if (!/^[a-zA-Z0-9_-]+$/.test(form.username)) { toast.error("Username may only contain letters, numbers, hyphens, and underscores"); return; }
        setLoading(true);
        try {
            // Forward the invite JWT so the backend can validate the
            // early-access gate. Without this, the public /register
            // endpoint accepts any email and the gate is decorative.
            await register({
                ...form,
                invitation_token: inviteToken || undefined,
            });
            toast.success("Account created");
        } catch (err: unknown) {
            toast.error(extractErrorMessage(err, "Registration failed"));
        } finally {
            setLoading(false);
        }
    };

    const fields = [
        { name: "full_name", label: "Full name", type: "text", placeholder: "John Doe", required: false, id: "register-full-name", readOnly: false, autoComplete: "name" },
        { name: "username", label: "Username", type: "text", placeholder: "johndoe", required: true, id: "register-username", readOnly: false, autoComplete: "username" },
        { name: "email", label: "Email", type: "email", placeholder: "you@example.com", required: true, id: "register-email", readOnly: tokenValid === true, autoComplete: "email" },
        { name: "password", label: "Password", type: "password", placeholder: "Min 8 characters", required: true, id: "register-password", readOnly: false, autoComplete: "new-password" },
    ];

    const focusRing = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-page)]";

    // Still validating token
    if (inviteToken && tokenValid === null) {
        return (
            <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center">
                <LoadingSpinner />
            </div>
        );
    }

    // No token or invalid token — show gated message
    if (!tokenValid) {
        return (
            <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center px-6">
                <div className="w-full max-w-sm text-center">
                    <div className="flex flex-col items-center mb-8">
                        <Link
                            href="/"
                            className={`flex items-center gap-2 group rounded-sm ${focusRing}`}
                            aria-label="Finance OS home"
                        >
                            <span className="w-7 h-7 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-edge)] flex items-center justify-center">
                                <span className="font-mono text-[13px] font-semibold text-[var(--accent)]">Tx</span>
                            </span>
                            <span className="text-[14px] font-semibold text-[var(--text-primary)] tracking-tight">Finance OS</span>
                        </Link>
                    </div>
                    <div className="surface-card p-8">
                        <div className="w-12 h-12 rounded-full bg-[var(--bg-muted)] border border-[var(--border-default)] flex items-center justify-center mx-auto mb-5">
                            <FiShield className="w-5 h-5 text-[var(--text-muted)]" />
                        </div>
                        <h1 className="text-lg font-semibold text-[var(--text-primary)] mb-2">Early Access Only</h1>
                        {tokenError ? (
                            <p className="text-sm text-[var(--danger)] mb-4">{tokenError}</p>
                        ) : (
                            <p className="text-sm text-[var(--text-muted)] mb-4 leading-relaxed">
                                Registration is currently invite-only. Request early access from our homepage and we&apos;ll send you an invitation link once approved.
                            </p>
                        )}
                        <div className="flex flex-col gap-2">
                            <Link
                                href="/"
                                className={`w-full h-10 inline-flex items-center justify-center text-[13px] font-medium bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md hover:bg-[var(--accent-strong)] transition-colors ${focusRing}`}
                            >
                                Request early access
                            </Link>
                            <Link
                                href="/login"
                                className={`w-full h-10 inline-flex items-center justify-center text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors ${focusRing}`}
                            >
                                Already have an account? Sign in
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // Valid token — show registration form
    return (
        <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center px-6">
            <div className="w-full max-w-sm">
                <div className="flex flex-col items-center mb-8">
                    <Link
                        href="/"
                        className={`flex items-center gap-2 group rounded-sm ${focusRing}`}
                        aria-label="Finance OS home"
                    >
                        <span className="w-7 h-7 rounded-md bg-[var(--accent-soft)] border border-[var(--accent-edge)] flex items-center justify-center">
                            <span className="font-mono text-[13px] font-semibold text-[var(--accent)]">Tx</span>
                        </span>
                        <span className="text-[14px] font-semibold text-[var(--text-primary)] tracking-tight">Finance OS</span>
                    </Link>
                    <h1 className="text-[22px] font-semibold text-[var(--text-primary)] mt-7 tracking-tight">Create account</h1>
                    <p className="text-[13px] text-[var(--text-subtle)] mt-1">AI-powered tax compliance intelligence</p>
                </div>

                <div className="bg-[var(--success-soft)] border border-[var(--success)]/25 rounded-md px-3 py-2 mb-4">
                    <p className="text-xs text-[var(--success)]">Your invitation has been verified. Complete the form below to create your account.</p>
                </div>

                <div className="surface-card p-6">
                    <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loading}>
                        {fields.map((f, idx) => (
                            <div key={f.name}>
                                <label htmlFor={f.id} className="text-xs font-medium text-[var(--text-muted)] mb-1.5 block">{f.label}</label>
                                <input
                                    id={f.id}
                                    type={f.type}
                                    name={f.name}
                                    autoComplete={f.autoComplete}
                                    autoFocus={idx === 0 && !f.readOnly}
                                    value={form[f.name as keyof typeof form]}
                                    onChange={handleChange}
                                    className={`w-full h-10 px-3 bg-[var(--bg-page)] border border-[var(--border-emphasis)] rounded-md text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-disabled)] transition-colors focus:outline-none focus:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-elevated)] ${f.readOnly ? "opacity-60 cursor-not-allowed" : ""}`}
                                    placeholder={f.placeholder}
                                    required={f.required}
                                    readOnly={f.readOnly}
                                    aria-readonly={f.readOnly}
                                    minLength={f.name === "password" ? 8 : undefined}
                                    maxLength={f.name === "password" ? 128 : undefined}
                                />
                            </div>
                        ))}
                        <button
                            type="submit"
                            disabled={loading}
                            className={`w-full h-10 text-[13px] font-medium bg-[var(--accent)] text-[var(--accent-contrast)] rounded-md hover:bg-[var(--accent-strong)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer mt-2 ${focusRing}`}
                        >
                            {loading ? "Creating…" : "Create account"}
                        </button>
                    </form>
                    {(providers.includes("google") || providers.includes("microsoft")) && (
                        <>
                            <div className="flex items-center gap-3 my-5">
                                <div className="flex-1 h-px bg-[var(--border-default)]" />
                                <span className="microtype">or continue with</span>
                                <div className="flex-1 h-px bg-[var(--border-default)]" />
                            </div>
                            <div className="space-y-2">
                                {providers.includes("google") && (
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                const res = await oauthApi.getGoogleUrl();
                                                window.location.href = res.data.url;
                                            } catch (err: unknown) {
                                                const status = (err as { response?: { status?: number } })?.response?.status;
                                                if (status === 404) {
                                                    toast.error("Google sign-in not yet configured. Set GOOGLE_CLIENT_ID in backend .env to enable.");
                                                } else {
                                                    toast.error("Failed to start Google sign-in");
                                                }
                                            }
                                        }}
                                        className={`w-full h-10 text-[13px] font-medium bg-[var(--bg-surface)] border border-[var(--border-emphasis)] text-[var(--text-primary)] rounded-md hover:bg-[var(--bg-hover)] hover:border-[var(--text-disabled)] transition-colors cursor-pointer flex items-center justify-center gap-2.5 ${focusRing}`}
                                    >
                                        <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                                        Continue with Google
                                    </button>
                                )}
                                {providers.includes("microsoft") && (
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                const res = await oauthApi.getMicrosoftUrl();
                                                window.location.href = res.data.url;
                                            } catch (err: unknown) {
                                                const status = (err as { response?: { status?: number } })?.response?.status;
                                                if (status === 404) {
                                                    toast.error("Microsoft sign-in not yet configured. Set MICROSOFT_CLIENT_ID in backend .env to enable.");
                                                } else {
                                                    toast.error("Failed to start Microsoft sign-in");
                                                }
                                            }
                                        }}
                                        className={`w-full h-10 text-[13px] font-medium bg-[var(--bg-surface)] border border-[var(--border-emphasis)] text-[var(--text-primary)] rounded-md hover:bg-[var(--bg-hover)] hover:border-[var(--text-disabled)] transition-colors cursor-pointer flex items-center justify-center gap-2.5 ${focusRing}`}
                                    >
                                        <svg className="w-4 h-4" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>
                                        Continue with Microsoft
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                </div>
                <p className="text-center text-[12px] text-[var(--text-subtle)] mt-5">
                    Have an account?{" "}<Link href="/login" className={`text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors rounded-sm ${focusRing}`}>Sign in</Link>
                </p>
            </div>
        </div>
    );
}

export default function RegisterPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center">
                    <LoadingSpinner />
                </div>
            }
        >
            <RegisterInner />
        </Suspense>
    );
}
