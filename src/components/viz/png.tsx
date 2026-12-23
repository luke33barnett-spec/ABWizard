"use client";

import { Download } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "@/components/ui";
import { useData } from "@/components/providers/DataProvider";

const PROPS = ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "fill-opacity", "font-size", "font-weight", "text-anchor", "dominant-baseline", "paint-order", "stroke-linejoin", "stroke-linecap"];

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Draws an on-page SVG (theme tokens resolved) onto a canvas with a title and the active filters, and returns a PNG. */
export async function svgToPng(svg: SVGSVGElement, title: string, caption: string, scale = 2): Promise<Blob> {
  const box = svg.viewBox.baseVal;
  const w = box?.width || svg.clientWidth;
  const h = box?.height || svg.clientHeight;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll<SVGElement>("*")];
  const to = [copy, ...copy.querySelectorAll<SVGElement>("*")];
  from.forEach((el, i) => {
    const cs = getComputedStyle(el);
    for (const p of PROPS) {
      const v = cs.getPropertyValue(p);
      if (v) (to[i] as SVGElement).style.setProperty(p, v);
    }
  });
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(w * scale));
  copy.setAttribute("height", String(h * scale));
  copy.style.fontFamily = "system-ui, sans-serif";
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  const img = new Image();
  await new Promise<void>((ok, no) => {
    img.onload = () => ok();
    img.onerror = () => no(new Error("The chart could not be drawn."));
    img.src = url;
  });
  const css = getComputedStyle(svg); // a report sheet is light whatever the app theme
  const pad = 20 * scale;
  const head = 54 * scale;
  const c = document.createElement("canvas");
  c.width = w * scale + pad * 2;
  c.height = h * scale + head + pad;
  const g = c.getContext("2d")!;
  g.fillStyle = css.getPropertyValue("--surface").trim();
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = css.getPropertyValue("--ink").trim();
  g.font = `600 ${17 * scale}px system-ui, sans-serif`;
  g.fillText(title, pad, 26 * scale, c.width - pad * 2);
  g.fillStyle = css.getPropertyValue("--ink-2").trim();
  g.font = `${12 * scale}px system-ui, sans-serif`;
  g.fillText(caption, pad, 45 * scale, c.width - pad * 2);
  g.drawImage(img, pad, head);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The PNG could not be created."))), "image/png"));
}

export function PngButton({ target, title }: { target: RefObject<HTMLElement | null>; title: string }) {
  const { teamLabel, periodText, setNotice } = useData();
  return (
    <Button size="sm" variant="ghost" className="no-print" onClick={async () => {
      const svg = target.current?.querySelector<SVGSVGElement>("svg[data-chart]");
      if (!svg) return setNotice("There is no chart to download yet.");
      try {
        saveBlob(await svgToPng(svg, title, `${teamLabel} · ${periodText} · imported tracking data`), `${title.replace(/[^\w]+/g, "-").toLowerCase()}.png`);
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "The chart could not be downloaded.");
      }
    }}>
      <Download aria-hidden /> PNG
    </Button>
  );
}
