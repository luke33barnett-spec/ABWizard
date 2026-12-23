"use client";

import { Dialog as D, DropdownMenu as M, Popover as P } from "radix-ui";
import { ChevronDown, X } from "lucide-react";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "outline" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
  primary: "bg-crimson text-white hover:bg-crimson-hi border-transparent",
  outline: "border-line-strong bg-surface text-ink hover:bg-surface-2",
  ghost: "border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger: "border-bad/60 text-bad hover:bg-bad/10",
};
export function btn(variant: Variant = "outline", size: "sm" | "md" = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
    size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-9 px-3.5 text-sm",
    VARIANT[variant],
    className,
  );
}
export function Button({ variant, size, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return <button type="button" className={btn(variant, size, className)} {...p} />;
}

/** One card level only: a titled block on the page. */
export function Section({ title, sub, actions, children, className, id, flush }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string; flush?: boolean }) {
  return (
    <section id={id} className={cn("min-w-0 rounded-lg border border-line bg-surface", className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-3.5 sm:px-5">
          <div className="min-w-0">
            {title ? <h2 className="text-lg font-semibold leading-7 tracking-tight">{title}</h2> : null}
            {sub ? <p className="max-w-[75ch] text-sm text-ink-2">{sub}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? "pt-3" : "p-4 sm:px-5"}>{children}</div>
    </section>
  );
}

export function PageHead({ title, sub, actions, crumbs }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; crumbs?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {crumbs}
        <h1 className="text-[28px] font-semibold leading-9 tracking-tight">{title}</h1>
        {sub ? <p className="text-ink-2">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-md border border-line-strong p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={cn("h-7 whitespace-nowrap rounded px-2.5 text-[13px] transition-colors", o.value === value ? "bg-surface-3 font-medium text-ink" : "text-ink-2 hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, label, showLabel, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; group?: string }[]; label: string; showLabel?: boolean; className?: string }) {
  const groups = [...new Set(options.map((o) => o.group))];
  const opt = (o: { value: T; label: string }) => <option key={o.value} value={o.value}>{o.label}</option>;
  return (
    <label className={cn("inline-flex min-w-0 items-center gap-2 text-sm", className)}>
      <span className={showLabel ? "whitespace-nowrap text-ink-2" : "sr-only"}>{label}</span>
      <span className="relative inline-flex min-w-0 flex-1">
        <select value={value} onChange={(e) => onChange(e.target.value as T)} className="h-9 w-full min-w-0 appearance-none truncate rounded-md border border-line-strong bg-surface pl-3 pr-8 text-sm text-ink hover:bg-surface-2">
          {groups.map((g) => (g ? <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map(opt)}</optgroup> : options.filter((o) => !o.group).map(opt)))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 size-4 text-ink-3" aria-hidden />
      </span>
    </label>
  );
}

export const inputCls = "h-9 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3";

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-sm text-ink-2 hover:text-ink">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4" /> {children}
    </label>
  );
}

const TONE = { neutral: "border-line-strong text-ink-2", good: "border-good/50 text-good", bad: "border-bad/50 text-bad", warn: "border-warn/50 text-warn", accent: "border-accent/50 text-accent", solid: "border-transparent bg-surface-3 font-medium text-ink" };
export function Tag({ tone = "neutral", children, title }: { tone?: keyof typeof TONE; children: ReactNode; title?: string }) {
  return <span title={title} className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 text-[13px] leading-[22px]", TONE[tone])}>{children}</span>;
}

export function Drawer({ open, onClose, title, sub, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <D.Content className={cn("fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-line-strong bg-surface shadow-2xl outline-none", wide ? "max-w-[min(100vw,1080px)]" : "max-w-[min(100vw,640px)]")}>
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
            <div className="min-w-0">
              <D.Title className="text-lg font-semibold">{title}</D.Title>
              <D.Description className={sub ? "text-sm text-ink-2" : "sr-only"}>{sub ?? "Details"}</D.Description>
            </div>
            <D.Close className={btn("ghost", "sm", "px-1.5")} aria-label="Close"><X /></D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Modal({ open, onClose, title, sub, children, className }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <D.Content className={cn("fixed left-1/2 top-[8vh] z-50 flex max-h-[84vh] w-[min(94vw,640px)] -translate-x-1/2 flex-col rounded-lg border border-line-strong bg-surface shadow-2xl outline-none", className)}>
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
            <div>
              <D.Title className="text-lg font-semibold">{title}</D.Title>
              <D.Description className={sub ? "text-sm text-ink-2" : "sr-only"}>{sub ?? "Dialog"}</D.Description>
            </div>
            <D.Close className={btn("ghost", "sm", "px-1.5")} aria-label="Close"><X /></D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function Pop({ trigger, children, align = "start", className }: { trigger: ReactNode; children: ReactNode; align?: ComponentProps<typeof P.Content>["align"]; className?: string }) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content align={align} sideOffset={6} collisionPadding={12} className={cn("z-50 max-h-[70vh] w-80 max-w-[94vw] overflow-y-auto rounded-lg border border-line-strong bg-surface p-4 text-sm shadow-xl outline-none", className)}>{children}</P.Content>
      </P.Portal>
    </P.Root>
  );
}

export function Menu({ trigger, items }: { trigger: ReactNode; items: { label: string; onSelect: () => void }[] }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align="end" sideOffset={6} className="z-50 min-w-48 rounded-lg border border-line-strong bg-surface p-1 text-sm shadow-xl">
          {items.map((i) => <M.Item key={i.label} onSelect={i.onSelect} className="cursor-pointer rounded px-3 py-1.5 outline-none data-[highlighted]:bg-surface-2">{i.label}</M.Item>)}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-line-strong px-5 py-6">
      <p className="font-medium">{title}</p>
      {children ? <div className="max-w-[70ch] text-sm text-ink-2">{children}</div> : null}
      {action}
    </div>
  );
}
export function ErrorNote({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-bad/50 px-4 py-3 text-sm">
      <span><strong className="text-bad">Could not load this.</strong> {error}</span>
      {retry ? <Button size="sm" onClick={retry}>Try again</Button> : null}
    </div>
  );
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("skeleton h-40 w-full", className)} />;
