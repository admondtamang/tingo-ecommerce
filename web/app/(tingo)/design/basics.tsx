"use client";

import { useState } from "react";
import { Badge } from "@/components/ds/badge";
import { Button, IconButton, IconLink } from "@/components/ds/button";
import { Card, KpiCard } from "@/components/ds/card";
import { Checkbox, RadioGroup, Switch } from "@/components/ds/choice";
import { ComboboxField, MultiComboboxField } from "@/components/ds/combobox";
import { Dialog, useConfirm } from "@/components/ds/dialog";
import { DropdownMenu } from "@/components/ds/dropdown-menu";
import { EmptyState } from "@/components/ds/empty-state";
import { PasswordField, TextArea, TextField } from "@/components/ds/field";
import { Add, ArrowUp2, Copy, Edit2, More, People, Refresh2, SearchNormal1, Trash } from "@/components/ds/icons";
import { alertAction, InlineAlert } from "@/components/ds/inline-alert";
import { Popover } from "@/components/ds/popover";
import { Select, SelectField } from "@/components/ds/select";
import { SidePanel } from "@/components/ds/side-panel";
import { Tooltip } from "@/components/ds/tooltip";
import { COUNTRIES } from "@/lib/countries";
import { Demo, Row } from "./demo";

const roles = [{ group: "Roles", options: [{ value: "viewer", label: "Viewer" }, { value: "editor", label: "Editor" }, { value: "owner", label: "Owner", disabled: true }] }];
const people = ["Ada", "Ben", "Chen", "Dina"].map((n) => ({ value: n, label: n, note: `${n.toLowerCase()}@example.com` }));

export function BasicsDemo() {
  const [text, setText] = useState("Customer-facing copy");
  const [role, setRole] = useState("editor");
  const [country, setCountry] = useState("NP");
  const [several, setSeveral] = useState(["Ada", "Chen"]);
  const [on, setOn] = useState(true);
  const [ship, setShip] = useState("standard");
  const [dialog, setDialog] = useState(false);
  const [panel, setPanel] = useState(false);
  const [ask, question] = useConfirm();
  return (
    <>
      <Demo id="Button">
        <Row label="Variants">
          <Button>Save changes</Button>
          <Button variant="secondary">Cancel</Button>
          <Button variant="tertiary" icon={Add}>Add member</Button>
          <Button variant="neutral">Neutral</Button>
          <Button variant="link">Link</Button>
        </Row>
        <Row label="States">
          <Button disabled>Disabled</Button>
          <Button pending>Saving</Button>
          <Button variant="secondary" pending>Saving</Button>
        </Row>
        <Row label="Destructive">
          <Button variant="destructive" icon={Trash}>Delete project</Button>
          <Button variant="destructive-soft">Remove</Button>
        </Row>
        <Row label="Sizes">
          <Button size="xs">Extra small</Button>
          <Button size="sm">Small</Button>
          <Button>Medium</Button>
          <Button size="lg">Large</Button>
          <IconButton label="More" icon={More} />
          <IconButton label="Delete" icon={Trash} danger />
          <IconLink label="Back to the top (a link)" icon={ArrowUp2} href="#top" />
        </Row>
      </Demo>
      <Demo id="TextField">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField id="d-name" label="Project name" required placeholder="e.g. Marketing site" value="" onChange={() => {}} hint="Shown to everyone on the project." />
          <TextField id="d-about" label="Description" optional value={text} onChange={setText} />
          <TextField id="d-slug" label="Slug" required value="Marketing Site" onChange={() => {}} error="Use lowercase letters, numbers and hyphens." />
          <TextField id="d-id" label="Project ID" value="prj_8f2c" onChange={() => {}} disabled />
          <TextField id="d-price" label="Price" prefix="$" suffix="USD" value="12.00" onChange={() => {}} />
          <TextField id="d-find" label="Find" icon={SearchNormal1} value="" onChange={() => {}} placeholder="Search" />
          <PasswordField id="d-pass" label="Password" value="correct horse" onChange={() => {}} />
          <TextArea id="d-area" label="What is it for?" maxLength={200} value={text} onChange={setText} />
        </div>
      </Demo>
      <Demo id="Select">
        <Row>
          <Select aria-label="Role" value={role} onChange={setRole} options={roles} className="w-50" />
          <Select aria-label="Language" value="" onChange={() => {}} options={[{ value: "en", label: "English" }]} placeholder="Choose a language" className="w-50" />
        </Row>
        <SelectField id="d-role" label="Role" value={role} onChange={setRole} options={roles} />
      </Demo>
      <Demo id="Combobox">
        <div className="grid gap-4 md:grid-cols-2">
          <ComboboxField id="d-country" label="Country" value={country} onChange={setCountry} options={COUNTRIES.map((c) => ({ value: c.code, label: c.name }))} search="Search countries" />
          <MultiComboboxField id="d-people" label="Members" value={several} onChange={setSeveral} options={people} placeholder="Add people" />
        </div>
      </Demo>
      <Demo id="Checkbox">
        <Row>
          <Checkbox label="Unchecked" checked={!on} onChange={(c) => setOn(!c)} />
          <Checkbox label="Checked" checked={on} onChange={setOn} />
          <Checkbox label="Some" checked={false} indeterminate onChange={() => {}} />
          <Checkbox label="Disabled" checked={false} disabled onChange={() => {}} />
        </Row>
      </Demo>
      <Demo id="Radio">
        <RadioGroup id="d-who" label="Who can see it" value={ship} onChange={setShip} inline options={[{ value: "standard", label: "Only my team" }, { value: "express", label: "Everyone" }]} />
        <RadioGroup id="d-ship" label="Delivery" value={ship} onChange={setShip} cards options={[{ value: "standard", label: "Standard", hint: "3 to 5 days", end: "$5.00" }, { value: "express", label: "Express", hint: "Tomorrow", end: "$12.00" }]} />
        <RadioGroup id="d-look" label="Layout, with pictures" value={ship} onChange={setShip} cards columns options={["Standard", "Express"].map((n) => ({ value: n.toLowerCase(), label: n, hint: "What it looks like", media: <span className="block h-16 rounded-md bg-surface-neutral" /> }))} />
      </Demo>
      <Demo id="Switch">
        <Row>
          <Switch label="Visible in the store" checked={on} onChange={setOn} />
          <Switch label="Small" small checked={on} onChange={setOn} />
          <Switch label="Danger" danger checked={on} onChange={setOn} />
          <Switch label="Disabled" disabled checked={on} onChange={setOn} />
        </Row>
      </Demo>
      <Demo id="Badge">
        <Row>
          <Badge variant="default">Default</Badge>
          <Badge>Secondary</Badge>
          <Badge variant="success">Live</Badge>
          <Badge variant="success-outline">Synced</Badge>
          <Badge variant="warning">Draft</Badge>
          <Badge variant="destructive">Failed</Badge>
          <Badge variant="info">New</Badge>
          <Badge variant="info-outline">Info outline</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="deep">Owner</Badge>
        </Row>
      </Demo>
      <Demo id="Card">
        <div className="grid gap-4 md:grid-cols-3">
          <KpiCard label="Orders today" value="1,248" note="12% more than yesterday" />
          <Card>A card</Card>
          <Card compact>A compact card</Card>
        </div>
      </Demo>
      <Demo id="InlineAlert">
        <InlineAlert title="Your trial ends in 5 days" actions={<Button variant="bare" className={alertAction}>See plans</Button>} onClose={() => {}}>Choose a plan to keep access to your reports.</InlineAlert>
        <InlineAlert tone="success" title="Import finished">248 members were added.</InlineAlert>
        <InlineAlert tone="warning" title="3 members have no email address">They won&apos;t get invitations until you add one.</InlineAlert>
        <InlineAlert tone="error" title="Couldn't save your changes">Check your connection, then try again.</InlineAlert>
        <InlineAlert>Only admins can see this page.</InlineAlert>
      </Demo>
      <Demo id="EmptyState">
        <div className="grid gap-4 md:grid-cols-3">
          <EmptyState icon={People} title="No members yet" actions={<Button icon={Add}>Add member</Button>}>Add the people you work with, so they can see your projects.</EmptyState>
          <EmptyState icon={SearchNormal1} tone="neutral" title="No members match" actions={<Button variant="secondary">Clear filters</Button>}>Try another name, or clear the filters.</EmptyState>
          <EmptyState icon={Refresh2} tone="error" title="Couldn't load members" actions={<Button variant="secondary">Try again</Button>}>Check your connection, then try again.</EmptyState>
        </div>
      </Demo>
      <Demo id="Dialog">
        <Row>
          <Button variant="secondary" onClick={() => setDialog(true)}>Open a dialog</Button>
          <Button variant="destructive-soft" onClick={() => ask({ title: "Delete this project?", text: "Its files go with it. This can't be undone.", action: "Delete project", destructive: true })}>Ask first</Button>
        </Row>
        <Dialog open={dialog} onClose={() => setDialog(false)} title="Invite people" description="They get an email with a link." actions={<Button onClick={() => setDialog(false)}>Send invitations</Button>}>
          <SelectField id="d-inv" label="Role" value={role} onChange={setRole} options={roles} />
        </Dialog>
        {question}
      </Demo>
      <Demo id="SidePanel">
        <Row><Button variant="secondary" onClick={() => setPanel(true)}>Open a panel</Button></Row>
        <SidePanel open={panel} onClose={() => setPanel(false)} title="Edit member" formId="d-form" dirty={text !== "Customer-facing copy"}>
          <form id="d-form" className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); setPanel(false); }}>
            <TextField id="d-first" label="Name" required value={text} onChange={setText} />
            <SelectField id="d-prole" label="Role" value={role} onChange={setRole} options={roles} />
          </form>
        </SidePanel>
      </Demo>
      <Demo id="DropdownMenu">
        <Row>
          <DropdownMenu label="Actions for Ada" items={[{ label: "Edit", icon: Edit2, onSelect: () => {} }, { label: "Copy", icon: Copy, onSelect: () => {} }, { label: "Disabled", disabled: true, onSelect: () => {} }]} danger={[{ label: "Delete", icon: Trash, onSelect: () => {} }]} />
        </Row>
      </Demo>
      <Demo id="Popover">
        <Row><Popover trigger={<Button variant="secondary">Details</Button>}>A little more about this thing.</Popover></Row>
      </Demo>
      <Demo id="Tooltip">
        <Row>
          <Tooltip content="A short label"><Button variant="secondary">Hover me</Button></Tooltip>
          <Tooltip content="To the right" side="right" tone="warning"><Button variant="secondary">Warning</Button></Tooltip>
        </Row>
      </Demo>
    </>
  );
}
