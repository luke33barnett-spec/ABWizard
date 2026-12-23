"use client";

import { useId, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { useData, type Hitter } from "@/components/providers/DataProvider";
import { inputCls } from "@/components/ui";
import { displayName } from "@/lib/baseball";
import { nameKey } from "@/lib/identity";
import { cn } from "@/lib/utils";

/** Searchable hitter list: type to filter, arrows to move, Enter to choose. Favorites, then recent, then everyone. */
export function PlayerPicker({ onPick, exclude = [], autoFocus, placeholder = "Search hitters" }: { onPick: (name: string) => void; exclude?: string[]; autoFocus?: boolean; placeholder?: string }) {
  const { hitters, user, filters } = useData();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const id = useId();
  const list = useMemo(() => {
    const words = nameKey(q.includes(",") ? q : `${q},`).replace("|", " ").trim().split(" ").filter(Boolean);
    const pool = hitters.filter((h) => !exclude.includes(h.name) && (q ? words.every((w) => nameKey(h.name).replace("|", " ").split(" ").concat(h.aliases.flatMap((a) => nameKey(a).split(/[| ]/))).some((p) => p.startsWith(w))) : filters.team === "ALL" || h.team === filters.team));
    const rank = (h: Hitter) => (user.favorites.includes(h.name) ? 0 : !q && user.recents.includes(h.name) ? 1 : h.ours ? 2 : 3);
    return [...pool].sort((a, b) => rank(a) - rank(b) || b.pas - a.pas).slice(0, 80);
  }, [q, hitters, exclude, user.favorites, user.recents, filters.team]);
  const cur = Math.min(at, Math.max(0, list.length - 1));
  return (
    <div>
      <input
        autoFocus={autoFocus} value={q} placeholder={placeholder} className={cn(inputCls, "w-full")} role="combobox" aria-expanded aria-controls={id} aria-activedescendant={list[cur] ? `${id}-${cur}` : undefined} aria-label={placeholder}
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n = Math.max(0, Math.min(list.length - 1, cur + (e.key === "ArrowDown" ? 1 : -1)));
            setAt(n);
            document.getElementById(`${id}-${n}`)?.scrollIntoView({ block: "nearest" });
          } else if (e.key === "Enter" && list[cur]) {
            e.preventDefault();
            onPick(list[cur].name);
          }
        }}
      />
      <ul id={id} role="listbox" aria-label="Hitters" className="mt-2 max-h-[52vh] overflow-y-auto">
        {list.map((h, i) => (
          <li key={h.name} id={`${id}-${i}`} role="option" aria-selected={i === cur} onMouseMove={() => i !== cur && setAt(i)} onClick={() => onPick(h.name)} className={cn("flex cursor-pointer items-center justify-between gap-3 rounded px-2.5 py-1.5", i === cur && "bg-surface-2")}>
            <span className="flex min-w-0 items-center gap-2"><span className="truncate">{displayName(h.name)}</span>{user.favorites.includes(h.name) ? <Star className="size-3.5 shrink-0 fill-warn text-warn" aria-label="Favorite" /> : null}{!h.ours && h.team ? <span className="text-[13px] text-ink-3">{h.team}</span> : null}</span>
            <span className="num shrink-0 text-[13px] text-ink-3">{h.pas} PA</span>
          </li>
        ))}
        {!list.length ? <li className="px-2.5 py-3 text-sm text-ink-2">No hitter matches “{q}”.</li> : null}
      </ul>
    </div>
  );
}
