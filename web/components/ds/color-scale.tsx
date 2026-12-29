"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "./button";
import { tableAction } from "./data-table";

const weights = [
  { weight: 50, mix: "10% colour, rest white", fill: "bg-primary-50" },
  { weight: 100, mix: "31% colour, rest white", fill: "bg-primary-100" },
  { weight: 200, mix: "45% colour, rest white", fill: "bg-primary-200" },
  { weight: 300, mix: "60% colour, rest white", fill: "bg-primary-300" },
  { weight: 400, mix: "75% colour, rest white", fill: "bg-primary-400" },
  { weight: 500, mix: "88% colour, rest white", fill: "bg-primary-500" },
  { weight: 600, mix: "The colour itself", fill: "bg-primary-600" },
  { weight: 700, mix: "90% colour, rest black", fill: "bg-primary-700" },
  { weight: 800, mix: "75% colour, rest black", fill: "bg-primary-800" },
  { weight: 900, mix: "35% colour, rest black", fill: "bg-primary-900" },
];

/** Any CSS colour as #rrggbb: a mixed one is reported as color(srgb …), so a canvas has to draw it. */
function toHex(color: string) {
  const canvas = document.createElement("canvas").getContext("2d");
  if (!canvas) return "";
  canvas.fillStyle = color;
  canvas.fillRect(0, 0, 1, 1);
  return "#" + [...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, "0")).join("");
}

/** The ten weights of the theme's primary colour, or of one you try out. */
export function ColorScale() {
  const [picked, setPicked] = useState("");
  const [values, setValues] = useState<string[]>([]);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () => setValues([...(strip.current?.children ?? [])].map((c) => toHex(getComputedStyle(c).backgroundColor)));
    read();
    const theme = new MutationObserver(read);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => theme.disconnect();
  }, [picked]);
  return (
    // data-theme without a name: the weights are computed again here, from the --primary set on it.
    <div data-theme="" style={picked ? ({ "--primary": picked } as CSSProperties) : undefined} className="flex min-w-0 flex-col gap-3 font-sans text-body-1 text-body">
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-9 items-center gap-2 font-semibold text-heading">
          Base colour
          {values[6] && <input type="color" value={picked || values[6]} onChange={(e) => setPicked(e.target.value)} className="h-9 w-12 cursor-pointer rounded-md border border-control bg-surface-raised p-1 focus-ring" />}
        </label>
        {picked && (
          <Button variant="bare" className={tableAction} onClick={() => setPicked("")}>
            Back to the theme colour
          </Button>
        )}
      </div>
      <div ref={strip} aria-hidden="true" className="flex h-14 overflow-hidden rounded-lg border border-divider">
        {weights.map((w) => (
          <span key={w.weight} className={`flex-1 ${w.fill}`} />
        ))}
      </div>
      <div className="overflow-x-auto focus-ring" tabIndex={0} role="region" aria-label="Weights">
        <table className="w-full text-left whitespace-nowrap">
          <thead className="text-caption-1 text-muted">
            <tr className="border-b border-divider">
              <th scope="col" className="py-1.5 pr-4 font-normal">Weight</th>
              <th scope="col" className="py-1.5 pr-4 font-normal">Mix</th>
              <th scope="col" className="py-1.5 pr-4 font-normal">Value</th>
            </tr>
          </thead>
          <tbody>
            {weights.map((w, i) => (
              <tr key={w.weight} className="border-b border-divider">
                <th scope="row" className="py-1.5 pr-4 font-semibold text-heading">
                  <span className={`mr-2 inline-block size-6 rounded-sm border border-divider align-middle ${w.fill}`} />
                  {w.weight}
                </th>
                <td className="py-1.5 pr-4">{w.mix}</td>
                <td className="py-1.5 pr-4 font-mono text-body-2">{values[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
