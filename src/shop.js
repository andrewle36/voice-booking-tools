// Example shop. Hours are minutes after midnight in the shop's time zone, by weekday (0 = Sunday, closed here).
// A date key overrides the weekday for that day (special hours); `closed` days take no bookings at all.
export const SHOP = {
  name: "Demo Auto Service",
  tz: "America/Los_Angeles",
  address: "123 Example St, Anytown, CA",
  hours: { 1: [480, 1080], 2: [480, 1080], 3: [480, 1080], 4: [480, 1080], 5: [480, 1080], 6: [480, 960], "2026-12-24": [480, 720] },
  closed: ["2026-12-25", "2027-01-01"],
  perSlot: 2, // normal jobs that can start at the same time
  longGapMs: 30 * 60e3, // long jobs need their own time, 30 minutes from any other long job
  services: {
    inspection: { label: "Inspection", long: false },
    oil_change: { label: "Oil change", long: false },
    diagnostic: { label: "Diagnostic", long: true },
    classic_inspection: { label: "Inspection, 1999 or older", long: true },
  },
};
