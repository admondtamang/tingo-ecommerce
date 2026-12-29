"use client";

import { useState } from "react";
import { Calendar } from "@/components/ds/calendar";
import { DateField, DateRangeFilter } from "@/components/ds/date-picker";
import { PhoneNumberField } from "@/components/ds/phone-number-input";
import { TimePicker } from "@/components/ds/time-picker";
import { dayText, rangeText } from "@/lib/days";
import { Demo, Row } from "./demo";

const none = { from: "", to: "" };

export function DatesDemo() {
  const [day, setDay] = useState("2026-08-12");
  const [range, setRange] = useState({ from: "2026-08-10", to: "2026-08-16" });
  const [start, setStart] = useState("");
  const [placed, setPlaced] = useState(none);
  const [joined, setJoined] = useState({ from: "2026-08-28", to: "2026-09-03" });
  const [time, setTime] = useState("09:30");
  const [reminder, setReminder] = useState("");
  const [evening, setEvening] = useState("18:45");
  const [phone, setPhone] = useState("+16145550123");
  const [nepal, setNepal] = useState("");
  const [old, setOld] = useState("(555) 010-2030");
  return (
    <>
      <Demo id="Calendar">
        <div className="flex flex-wrap gap-6">
          <div>
            <Calendar aria-label="One day" value={day} onChange={setDay} className="rounded-lg border border-divider" />
            <p className="mt-2 text-caption-1 text-muted">{dayText(day) || "Nothing chosen"}</p>
          </div>
          <div>
            <Calendar aria-label="Range of days" mode="range" value={range} onChange={setRange} className="rounded-lg border border-divider" />
            <p className="mt-2 text-caption-1 text-muted">{rangeText(range) || "Nothing chosen"}</p>
          </div>
          <div>
            <Calendar aria-label="With limits" value="2026-08-12" onChange={() => {}} min="2026-08-05" max="2026-09-10" className="rounded-lg border border-divider" />
            <p className="mt-2 text-caption-1 text-muted">Aug 5 to Sep 10 only</p>
          </div>
        </div>
      </Demo>
      <Demo id="DatePicker">
        <div className="grid gap-4 md:grid-cols-2">
          <DateField id="d-start" label="Start date" optional value={start} onChange={setStart} hint={`Saved as "${start}"`} />
          <DateField id="d-end" label="End date" required value={day} onChange={setDay} error="Choose a day after the start." />
          <DateField id="d-closed" label="Closing date" value="2026-12-31" onChange={() => {}} disabled />
        </div>
        <Row label="Filters">
          <DateRangeFilter label="Placed" {...placed} onChange={setPlaced} />
          <DateRangeFilter label="Joined" {...joined} onChange={setJoined} />
          <DateRangeFilter label="Since" from="2026-08-12" to="" onChange={() => {}} />
        </Row>
      </Demo>
      <Demo id="TimePicker">
        <div className="flex flex-wrap gap-6">
          <TimePicker id="d-time" label="Start time" required value={time} onChange={setTime} />
          <TimePicker id="d-reminder" label="Reminder" optional value={reminder} onChange={setReminder} hint={`Saved as "${reminder}"`} />
          <TimePicker id="d-evening" label="24-hour clock" hours={24} value={evening} onChange={setEvening} />
          <TimePicker id="d-late" label="End time" required value="08:00" onChange={() => {}} error="Choose a time after the start." />
          <TimePicker id="d-shut" label="Closing time" value="17:00" onChange={() => {}} disabled />
        </div>
      </Demo>
      <Demo id="PhoneNumberInput">
        <div className="grid gap-4 md:grid-cols-2">
          <PhoneNumberField id="d-phone" label="Phone number" required value={phone} onChange={setPhone} hint={`Saved as "${phone}"`} />
          <PhoneNumberField id="d-nepal" label="Phone number in Nepal" optional defaultCountry="NP" value={nepal} onChange={setNepal} hint={`Saved as "${nepal}"`} />
          <PhoneNumberField id="d-old" label="An older number" value={old} onChange={setOld} hint={`Saved as "${old}"`} />
          <PhoneNumberField id="d-wrong" label="Phone number" value="614" onChange={() => {}} error="Enter the whole number." />
          <PhoneNumberField id="d-off" label="Phone number" value="+61412345678" onChange={() => {}} disabled />
        </div>
      </Demo>
    </>
  );
}
