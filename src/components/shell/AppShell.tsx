"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, Menu as MenuIcon, MonitorPlay, Moon, Search, Sun, SunMoon, X } from "lucide-react";
import { useData } from "@/components/providers/DataProvider";
import { FilterBar } from "@/components/shell/FilterBar";
import { useMethodology } from "@/components/shell/Methodology";
import { PlayerPicker } from "@/components/shell/PlayerPicker";
import { setTheme, useTheme } from "@/components/shell/theme";
import { Button, btn, Menu, Modal } from "@/components/ui";
import { idbGet } from "@/lib/persistence";
import { hitterHref } from "@/lib/baseball";
import { saveBlob } from "@/components/viz/png";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Team" },
  { href: "/hitters", label: "Hitters" },
  { href: "/compare", label: "Compare" },
  { href: "/scout", label: "Auto-Scout" },
  { href: "/ask", label: "Ask ABWizard" },
  { href: "/reports", label: "Reports" },
  { href: "/data", label: "Data" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const theme = useTheme();
  const methodology = useMethodology();
  const { status, notice, setNotice, progress } = useData();
  const [find, setFind] = useState(false);
  const [menu, setMenu] = useState(false);
  const present = path === "/present";

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        setFind(true);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const on = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const ThemeIcon = theme === "light" ? Sun : theme === "dark" ? Moon : SunMoon;
  const link = (n: (typeof NAV)[number], cls: string) => (
    <Link key={n.href} href={n.href} onClick={() => setMenu(false)} aria-current={on(n.href) ? "page" : undefined} className={cn(cls, on(n.href) ? "text-ink" : "text-ink-2 hover:text-ink")}>{n.label}</Link>
  );
  const search = <Modal open={find} onClose={() => setFind(false)} title="Find a hitter" sub="Arrow keys to move, Enter to open">
    <PlayerPicker autoFocus onPick={(n) => { setFind(false); router.push(hitterHref(n)); }} />
  </Modal>;
  const toast = notice ? (
    <div role="status" className="no-print fixed bottom-4 left-1/2 z-[60] flex w-[min(92vw,640px)] -translate-x-1/2 items-start gap-3 rounded-lg border border-line-strong bg-surface-2 px-4 py-3 text-sm shadow-xl">
      <span className="flex-1">{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X className="size-4" /></button>
    </div>
  ) : null;
  const body = status === "ready" || path === "/data" ? children : <Gate />;
  if (present) return <>{body}{toast}</>;

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded focus:bg-surface-3 focus:px-3 focus:py-2">Skip to content</a>
      <header className="no-print sticky top-0 z-40 border-b border-line bg-bg">
        <div className="mx-auto flex h-14 max-w-[1680px] items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-baseline gap-2" aria-label="ABWizard, team page">
            <span className="border-l-[3px] border-crimson-hi pl-2 text-lg font-semibold tracking-tight">ABWizard</span><span className="hidden text-sm text-ink-3 2xl:inline">Alabama Baseball</span>
          </Link>
          <nav aria-label="Main" className="hidden h-full items-stretch xl:ml-4 lg:flex">
            {NAV.map((n) => link(n, cn("flex items-center whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors xl:px-3", on(n.href) ? "border-crimson-hi" : "border-transparent")))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" aria-label="Find a hitter" onClick={() => setFind(true)} className="text-ink-2 xl:w-44 xl:justify-start"><Search aria-hidden /><span className="hidden sm:inline">Find a hitter</span><kbd className="ml-auto hidden font-sans text-xs text-ink-3 xl:inline">/</kbd></Button>
            <Button size="sm" variant="ghost" onClick={methodology} aria-label="How the numbers work" title="How the numbers work"><BookOpen aria-hidden /><span className="hidden 2xl:inline">Methodology</span></Button>
            <Link href="/present" className={btn("ghost", "sm", "hidden md:inline-flex")} title="Presentation mode" aria-label="Presentation mode"><MonitorPlay aria-hidden /><span className="hidden 2xl:inline">Present</span></Link>
            <Menu trigger={<Button size="sm" variant="ghost" aria-label="Theme" title="Theme"><ThemeIcon aria-hidden /></Button>} items={[{ label: "Dark", onSelect: () => setTheme("dark") }, { label: "Light", onSelect: () => setTheme("light") }, { label: "Match this device", onSelect: () => setTheme("system") }]} />
            <Button size="sm" variant="ghost" className="lg:hidden" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Menu">{menu ? <X /> : <MenuIcon />}</Button>
          </div>
        </div>
        {menu ? <nav aria-label="Main" className="grid grid-cols-2 gap-x-2 border-t border-line px-4 py-2 lg:hidden">{NAV.map((n) => link(n, "py-2 text-base"))}{link({ href: "/present", label: "Presentation mode" }, "py-2 text-base")}</nav> : null}
      </header>
      {status === "ready" && path !== "/data" ? <FilterBar /> : null}
      {status === "ready" && progress ? <p role="status" className="border-b border-line bg-surface-2 px-6 py-1.5 text-sm">{progress}…</p> : null}
      <main id="main" className="print-root mx-auto w-full max-w-[1680px] px-4 py-5 sm:px-6">{body}</main>
      {search}
      {toast}
    </>
  );
}

/** Shown on every page until there is data. */
function Gate() {
  const { status, error, progress, loadDemo, retryBoot } = useData();
  if (status === "booting" || status === "loading")
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3" role="status">
        <div className="size-7 animate-spin rounded-full border-2 border-line-strong border-t-crimson-hi" aria-hidden />
        <p className="text-ink-2">{progress ?? "Loading"}…</p>
      </div>
    );
  if (status === "restore-failed")
    return (
      <Problem title="Your saved data is still here, but it could not be opened">
        <p>{error}</p>
        <p>Nothing was deleted, and importing is paused so the saved copy cannot be overwritten. Try again first. If that fails, download the saved copy, then restore a backup on the Data page, or clear the damaged data there and import your CSV files.</p>
        <div className="flex flex-wrap gap-2 pt-2"><Button variant="primary" onClick={retryBoot}>Try again</Button><Button onClick={downloadRaw}>Download the saved copy</Button><Link href="/data" className={btn("ghost")}>Data page</Link></div>
      </Problem>
    );
  if (status === "error")
    return <Problem title="The local database could not start"><p>{error}</p><p>ABWizard needs a current version of Chrome, Edge, Firefox or Safari. Your saved data has not been touched.</p><Button variant="primary" onClick={retryBoot}>Try again</Button></Problem>;
  return (
    <Problem title="Import your pitch data to begin">
      <p>ABWizard reads TrackMan and TruMedia CSV exports. Files are read and stored in this browser and are never uploaded.</p>
      <div className="flex flex-wrap gap-2 pt-2"><Link href="/data" className={btn("primary")}>Import CSV files</Link><Button onClick={() => void loadDemo()}>Explore with fictional demo data</Button></div>
      <p className="text-sm text-ink-3">Used ABWizard before on this computer? Data belongs to one browser and one web address. Open the address you used then, or restore a backup on the Data page.</p>
    </Problem>
  );
}
function Problem({ title, children }: { title: string; children: ReactNode }) {
  return <div className="mx-auto max-w-2xl space-y-3 py-14 text-ink-2"><h1 className="text-[26px] font-semibold tracking-tight text-ink">{title}</h1>{children}</div>;
}
async function downloadRaw() {
  const s = (await idbGet<{ csv: Uint8Array; gz: boolean }>("dataset-snapshot-v3")) ?? (await idbGet<{ csv: Uint8Array; gz: boolean }>("dataset-snapshot-v2"));
  if (s) saveBlob(new Blob([s.csv as BlobPart]), `abwizard-saved-data.csv${s.gz ? ".gz" : ""}`);
}
