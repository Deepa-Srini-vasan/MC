/**
 * Order history notes a customer may read (order page, business orders, Track page). Everything else is written
 * for staff (duplicate flags, tags, old addresses, refund steps), so a note is hidden unless it is listed here.
 */
const FOR_CUSTOMERS = [
  /^Payment not completed( within \d+ minutes)?$/,
  /^(Confirmed|Cancelled) by WhatsApp reply$/,
  /^Refund completed$/,
  /^Courier is returning the parcel: [^·\n]*$/,
];

export const customerNote = (note: string | null | undefined): string | null => (note && FOR_CUSTOMERS.some((r) => r.test(note)) ? note : null);
