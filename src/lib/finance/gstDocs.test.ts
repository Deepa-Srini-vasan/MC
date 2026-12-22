import { test } from "node:test";
import assert from "node:assert/strict";
import { einvoiceJson, ewayBillJson, gstDocProblems, stateCode } from "@/lib/finance/gstDocs";

const seller = { gstin: "33AAACM1234A1Z5", name: "MM Nutri Foodzee Pvt Ltd", line1: "1 Mill Road", city: "Tiruchengode", state: "Tamil Nadu", pincode: "637211" };
const buyer = { gstin: "33AAAFS1234K1ZI", name: "Sri Murugan Traders", line1: "14 Market Street", city: "Erode", state: "Tamil Nadu", pincode: "638001" };
// ₹22,800 incl. 5% GST on 240 packs, plus ₹250 freight at 18%.
const lines = [
  { key: "a", description: "Black Rice Noodles", variantLabel: "200 g", hsn: "19023010", qty: 240, rate: 5, gross: 2280000, taxable: 2171429, cgst: 54285, sgst: 54286, igst: 0 },
  { key: "shipping", description: "Shipping charges", variantLabel: "", hsn: "996812", qty: 1, rate: 18, gross: 25000, taxable: 21186, cgst: 1907, sgst: 1907, igst: 0 },
];
const doc = { number: "NFZ-100030", date: new Date("2026-12-14T06:00:00Z"), lines };

test("gst docs: e-invoice totals add up and use state codes", () => {
  const j = einvoiceJson(doc, seller, buyer);
  assert.equal(j.DocDtls.Dt, "14/12/2026");
  assert.equal(j.BuyerDtls.Pos, "33");
  assert.equal(j.ItemList[1].IsServc, "Y");
  assert.equal(j.ValDtls.TotInvVal, 23050);
  assert.equal(j.ValDtls.AssVal, 21926.15);
  assert.equal(Math.round((j.ValDtls.AssVal + j.ValDtls.CgstVal + j.ValDtls.SgstVal) * 100), 2305000);
});

test("gst docs: e-way bill lists goods only, freight as other value", () => {
  const b = ewayBillJson(doc, seller, buyer).billLists[0];
  assert.equal(b.itemList.length, 1);
  assert.equal(b.otherValue, 250);
  assert.equal(b.totInvValue, 23050);
  assert.equal(b.itemList[0].cgstRate, 2.5);
  assert.equal(b.toGstin, "33AAAFS1234K1ZI");
  assert.equal(ewayBillJson(doc, seller, { ...buyer, gstin: null }).billLists[0].toGstin, "URP");
});

test("gst docs: problems", () => {
  assert.deepEqual(gstDocProblems(seller, buyer, "einvoice"), []);
  assert.equal(gstDocProblems({ ...seller, gstin: null }, { ...buyer, gstin: null }, "einvoice").length, 2);
  assert.equal(stateCode("delhi"), "07");
});
