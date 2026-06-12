import type { Metadata } from "next";
import { Instrument_Sans, Newsreader, IBM_Plex_Mono } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider, THEME_BOOTSTRAP_SCRIPT } from "@/context/ThemeContext";
import "./globals.css";

// Ledger Ink pairing (see /DESIGN.md)
// Instrument Sans: crisp UI workhorse for dense compliance data.
// Newsreader: display serif with registrar gravitas — page titles and landing.
// Plex Mono: precision tabular numerics for amounts, GSTINs, deadlines.
const instrumentSans = Instrument_Sans({
    subsets: ["latin"],
    weight: ["400", "500", "600", "700"],
    display: "swap",
    variable: "--font-sans",
});

const newsreader = Newsreader({
    subsets: ["latin"],
    weight: ["400", "500", "600", "700"],
    style: ["normal", "italic"],
    display: "swap",
    variable: "--font-display",
});

const plexMono = IBM_Plex_Mono({
    subsets: ["latin"],
    weight: ["400", "500", "600"],
    display: "swap",
    variable: "--font-plex-mono",
});

export const metadata: Metadata = {
    title: "Finance OS — AI compliance & finance operations",
    description:
        "The AI-powered operating system for Indian compliance and finance teams — notices, deadlines, documents, agents and automation in one workspace.",
    icons: {
        icon: "/favicon.svg",
    },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={`${instrumentSans.variable} ${newsreader.variable} ${plexMono.variable}`}>
            <head>
                {/* Sync theme bootstrap — runs before paint to apply the
                    persisted (or default Light) theme to <html>. Static
                    constant; no user input. */}
                <script
                    // eslint-disable-next-line react/no-danger
                    dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
                />
            </head>
            <body className={instrumentSans.className}>
                <ThemeProvider>
                    <AuthProvider>
                        {children}
                        <Toaster
                            position="bottom-right"
                            toastOptions={{
                                duration: 3000,
                                style: {
                                    background: "var(--bg-elevated)",
                                    color: "var(--text-primary)",
                                    border: "1px solid var(--border-default)",
                                    borderRadius: "8px",
                                    fontSize: "14px",
                                    boxShadow: "var(--shadow-lg)",
                                },
                                success: { iconTheme: { primary: "var(--success)", secondary: "var(--bg-elevated)" } },
                                error: { iconTheme: { primary: "var(--danger)", secondary: "var(--bg-elevated)" } },
                            }}
                        />
                    </AuthProvider>
                </ThemeProvider>
            </body>
        </html>
    );
}
