import { test } from "node:test";
import assert from "node:assert/strict";
import { statementCsv, dueReminderNeeded, reorderCases } from "@/lib/b2b/b2bStatement";

const d = (s: string) => new Date(`${s}T10:00:00Z`);

test("statement: invoices and payments in date order with a running balance", () => {
  const csv = statementCsv(
    [
      { number: "NFZ-1", createdAt: d("2026-11-01"), poNumber: "PO-7", status: "DELIVERED", totalPaise: 100000, dueDate: d("2026-12-01") },
      { number: "NFZ-2", createdAt: d("2026-11-10"), poNumber: null, status: "CANCELLED", totalPaise: 50000, dueDate: null },
      { number: "NFZ-3", createdAt: d("2026-11-20"), poNumber: "=cmd", status: "SHIPPED", totalPaise: 20000, dueDate: null },
    ],
    [{ orderNumber: "NFZ-1", receivedAt: d("2026-11-15"), amountPaise: 60000, method: "NEFT", reference: "UTR1" }],
    { name: "Shop, \"One\"", gstin: "33AAAAA0000A1Z5" },
    d("2026-12-14"),
  ).split("\r\n");
  assert.equal(csv[0], '"Statement of account: Shop, ""One""",GSTIN 33AAAAA0000A1Z5,As on 2026-12-14');
  assert.equal(csv[2], "2026-11-01,Invoice,NFZ-1,PO-7,2026-12-01,1000.00,,1000.00,");
  assert.equal(csv[3], "2026-11-15,Payment,NFZ-1,,,,600.00,400.00,NEFT UTR1");
  assert.equal(csv[4], "2026-11-20,Invoice,NFZ-3,'=cmd,,200.00,,600.00,");
  assert.match(csv[5], /Closing balance,,,600\.00/);
  assert.ok(!csv.join("").includes("NFZ-2"));
});

test("overdue reminders: only past due, with a balance, and not too often", () => {
  const now = d("2026-12-14");
  const base = { dueDate: d("2026-12-01"), balancePaise: 5000, dueRemindedAt: null };
  assert.equal(dueReminderNeeded(base, 7, now), true);
  assert.equal(dueReminderNeeded(base, 0, now), false);
  assert.equal(dueReminderNeeded({ ...base, balancePaise: 0 }, 7, now), false);
  assert.equal(dueReminderNeeded({ ...base, dueDate: d("2026-12-20") }, 7, now), false);
  assert.equal(dueReminderNeeded({ ...base, dueRemindedAt: d("2026-12-10") }, 7, now), false);
  assert.equal(dueReminderNeeded({ ...base, dueRemindedAt: d("2026-12-05") }, 7, now), true);
});

test("reorder rounds up to whole cases and the minimum", () => {
  assert.equal(reorderCases(48, 24, 1), 2);
  assert.equal(reorderCases(30, 24, 1), 2);
  assert.equal(reorderCases(10, 24, 3), 3);
});
