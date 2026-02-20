import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ClawOSIcon } from "../components/clawos-icon";
import { ThemeToggle } from "../components/theme-toggle";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClawOS Admin",
  description: "ClawOS AI Agent Operating System — Admin Panel"
};

const navSections = [
  {
    label: "Overview",
    items: [
      { href: "/", icon: "📊", text: "Dashboard" },
      { href: "/agents", icon: "🤖", text: "Agents" },
      { href: "/workflows", icon: "⚡", text: "Workflows" }
    ]
  },
  {
    label: "Security",
    items: [
      { href: "/approvals", icon: "✅", text: "Approvals" },
      { href: "/audit", icon: "📋", text: "Audit Log" },
      { href: "/policies", icon: "🛡️", text: "Policies" }
    ]
  },
  {
    label: "Operations",
    items: [
      { href: "/channels", icon: "📡", text: "Channels" },
      { href: "/memory", icon: "🧠", text: "Memory" },
      { href: "/costs", icon: "💰", text: "Costs" },
      { href: "/skills", icon: "🧩", text: "Skills" }
    ]
  },
  {
    label: "Settings",
    items: [
      { href: "/settings", icon: "⚙️", text: "General" },
      { href: "/settings/identity", icon: "🔑", text: "Identity" }
    ]
  }
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="app-layout">
          <aside className="sidebar">
            <Link href="/" className="sidebar-brand">
              <div className="sidebar-brand-icon"><ClawOSIcon size={32} /></div>
              <span className="sidebar-brand-text">ClawOS</span>
              <span className="sidebar-brand-badge">v0.1</span>
            </Link>

            {navSections.map((section) => (
              <div key={section.label} className="sidebar-section">
                <div className="sidebar-section-label">{section.label}</div>
                <nav className="sidebar-nav">
                  {section.items.map((item) => (
                    <Link key={item.href} href={item.href}>
                      <span className="nav-icon">{item.icon}</span>
                      {item.text}
                    </Link>
                  ))}
                </nav>
              </div>
            ))}

            <div className="sidebar-footer">
              <ThemeToggle />
              <form action="/api/auth/logout" method="post">
                <button type="submit" className="sidebar-footer-btn">
                  <span className="nav-icon">🚪</span>
                  Sign out
                </button>
              </form>
            </div>
          </aside>
          <main className="main-content">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
