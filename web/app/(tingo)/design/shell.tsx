"use client";

import { useState } from "react";
import { Button } from "@/components/ds/button";
import { TextArea, TextField } from "@/components/ds/field";
import { FormSection, FormSections } from "@/components/ds/form-section";
import { Box, People, ReceiptText, Setting2, Shop, User } from "@/components/ds/icons";
import { LayoutHeader } from "@/components/ds/layout-header";
import { Logo } from "@/components/ds/logo";
import { OrgSwitcher } from "@/components/ds/org-switcher";
import { SidebarNav, SidebarPanel } from "@/components/ds/sidebar-nav";
import { ThemeToggle } from "@/components/ds/theme-toggle";
import { UserMenu } from "@/components/ds/user-menu";
import { Demo, Row } from "./demo";

const groups = [
  { label: "Northwind", orgs: [{ id: "care", name: "Globe Care", note: "globecare.example.com" }, { id: "view", name: "Harbor View", note: "harborview.example.com" }] },
  { label: "Acme", orgs: [{ id: "labs", name: "Nova Labs (inactive)", note: "novalabs.example.com" }] },
];
const crumbs = ["Vendors", "Globe Care", "Products", "Winter coats"].map((label) => ({ href: `#${label}`, label }));

export function ShellDemo() {
  const [org, setOrg] = useState("care");
  const [menu, setMenu] = useState(false);
  const [text, setText] = useState("");
  const user = { name: "Ava Johnson", email: "ava.johnson@example.com", role: "Admin", links: [{ href: "#account", label: "Account settings", icon: User }], onSignOut: () => new Promise<void>((done) => setTimeout(done, 1500)) };
  const switcher = { label: "Switch organization", groups, value: org, onChange: setOrg };
  const nav = {
    label: "Example",
    path: "/people/ava",
    sections: [
      {
        items: [
          { href: "/orders", label: "Orders", icon: ReceiptText },
          { href: "/products", label: "Products", icon: Box },
          { label: "Accounts", icon: People, items: [{ href: "/companies", label: "Companies" }, { href: "/people", label: "People" }] },
        ],
      },
      {
        label: "Your shop",
        items: [
          { href: "/store", label: "Store page", icon: Shop },
          { label: "Settings", icon: Setting2, items: [{ href: "/company", label: "Company" }, { href: "/shipping", label: "Shipping" }] },
        ],
      },
    ],
    top: (rail: boolean) => (
      <>
        <span className={rail ? "flex h-8 self-center" : "flex h-8 items-center px-1"}><Logo mark={rail} /></span>
        <OrgSwitcher {...switcher} rail={rail} />
      </>
    ),
    bottom: (rail: boolean) => <UserMenu {...user} rail={rail} />,
  };
  return (
    <>
      <Demo id="Logo">
        <Row><Logo /><Logo word="TINGO Admin" /><Logo mark /></Row>
      </Demo>
      <Demo id="ThemeToggle">
        <Row label="Full"><ThemeToggle /></Row>
        <Row label="Compact"><ThemeToggle compact /></Row>
      </Demo>
      <Demo id="SidebarNav">
        <Row label="On a phone"><SidebarPanel {...nav} open={menu} onOpenChange={setMenu} /></Row>
        <div className="flex overflow-hidden rounded-xl border border-divider bg-surface-muted">
          <SidebarNav {...nav} className="relative flex h-140" />
          <div className="min-w-0 flex-1">
            <LayoutHeader crumbs={[{ href: "#people", label: "People" }]} current="Ava Johnson" />
          </div>
        </div>
      </Demo>
      <Demo id="OrgSwitcher">
        <div className="flex flex-wrap items-start gap-6">
          <div className="w-50"><OrgSwitcher {...switcher} /></div>
          <div className="w-50"><OrgSwitcher {...switcher} groups={[{ label: "Acme", orgs: [groups[0].orgs[0]] }]} value="care" /></div>
          <div className="w-10"><OrgSwitcher {...switcher} rail /></div>
        </div>
      </Demo>
      <Demo id="UserMenu">
        <div className="flex flex-wrap items-start gap-6">
          <div className="w-50"><UserMenu {...user} /></div>
          <UserMenu {...user} rail />
        </div>
      </Demo>
      <Demo id="LayoutHeader">
        <LayoutHeader current="Orders" />
        <LayoutHeader crumbs={crumbs.slice(0, 2)} current="Store order list"><Button variant="secondary" size="sm">Export</Button></LayoutHeader>
        <LayoutHeader crumbs={crumbs} current="Long wool coat"><Button size="sm">Save changes</Button></LayoutHeader>
        <div className="max-w-65"><LayoutHeader crumbs={crumbs} current="Notebooks and pens for the new office" /></div>
      </Demo>
      <section id="FormSection" aria-labelledby="FormSection-title" className="flex flex-col gap-2">
        <h2 id="FormSection-title" className="text-h6">FormSection</h2>
        <FormSections>
          <FormSection title="Basic info" description="Name the project and say what it is for, so people can tell it apart from the others.">
            <TextField id="s-name" label="Project name" required value="" onChange={() => {}} placeholder="Be clear and descriptive" />
            <TextArea id="s-about" label="Description" optional maxLength={200} value={text} onChange={setText} />
          </FormSection>
          <FormSection title="Contact" description="Who people should ask about this project." wide="Something wide, such as a table.">
            <TextField id="s-person" label="Contact name" value="" onChange={() => {}} />
          </FormSection>
        </FormSections>
      </section>
    </>
  );
}
