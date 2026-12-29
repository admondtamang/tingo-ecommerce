import { useId, type ReactNode } from "react";
import { Card } from "./card";

/** The sections of a long form. They stack by the width of this element, not of the window. */
export function FormSections({ children }: { children: ReactNode }) {
  return <div className="@container flex flex-col gap-6">{children}</div>;
}

/** One group of related fields: what they are for on the left, the fields on the right. In a SidePanel, use a plain column. */
export function FormSection({ title, description, children, wide }: { title: string; description?: ReactNode; children?: ReactNode; /** Across both columns, such as a table. */ wide?: ReactNode }) {
  const id = useId();
  return (
    <Card as="section" flush aria-labelledby={id} className="grid gap-x-7 gap-y-5 p-5 font-sans @min-[35rem]:grid-cols-[minmax(180px,25%)_minmax(0,1fr)] @min-[35rem]:p-8">
      <div>
        <h2 id={id} className="text-h6">{title}</h2>
        {description && <p className="mt-2 text-body-3 text-body">{description}</p>}
      </div>
      {children && <div className="flex min-w-0 flex-col gap-4">{children}</div>}
      {wide && <div className="col-span-full min-w-0">{wide}</div>}
    </Card>
  );
}
