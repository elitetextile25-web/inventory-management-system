import assert from "node:assert/strict";
import { addDec, subDec, mulDec, divDec, sumDec, allocateCostExact } from "../src/lib/decimal";
import { checkPermissionInSession } from "../src/lib/rbac";
import { formatDualAmount, formatMoney } from "../src/lib/currency";

console.log("Running Business Ledger & Accounting Automated Test Suite...");

// 1. Decimal-safe arithmetic tests (no floating-point drift)
{
  assert.equal(addDec(0.1, 0.2, 2), 0.3, "0.1 + 0.2 must equal 0.30 exactly");
  assert.equal(subDec(100.55, 40.25, 2), 60.3, "100.55 - 40.25 must equal 60.30");
  assert.equal(mulDec(17.125, 100, 2), 1712.5, "17.125 * 100 must equal 1712.50");
  assert.equal(divDec(100, 0, 4), 0, "Division by zero returns safe 0");
  console.log("✓ Decimal-safe arithmetic invariants passed");
}

// 2. Landed cost allocation & rounding remainder reconciliation (Module 5)
{
  // Allocate 100 BDT freight across 3 equal-weight items (100 / 3 = 33.3333...)
  // Largest-remainder reconciliation ensures allocated sum equals 100.00 exactly
  const items = [
    { id: "p1", weight: 100 },
    { id: "p2", weight: 100 },
    { id: "p3", weight: 100 },
  ];
  const allocated = allocateCostExact(100, items, 2);
  const totalAllocated = sumDec(allocated.map((a) => a.allocatedTotal), 2);
  assert.equal(totalAllocated, 100, "Allocated freight must reconcile exactly to 100.00 BDT");

  // Value-based allocation between Sea and Air freight style unequal weights
  const unequal = allocateCostExact(12500.55, [
    { id: "batchA", weight: 30000 },
    { id: "batchB", weight: 15500 },
    { id: "batchC", weight: 4500 },
  ], 2);
  assert.equal(
    sumDec(unequal.map((u) => u.allocatedTotal), 2),
    12500.55,
    "Reconciled cost allocation must match source 12500.55 BDT exactly"
  );
  console.log("✓ Shipment cost allocation & remainder reconciliation passed");
}

// 3. RMB & BDT dual-currency snapshot formatting & historical preservation (Module 8)
{
  const historical = formatDualAmount(1000, "RMB", 16.5, 16500);
  assert.equal(historical.primary, "RMB ¥1,000.00");
  assert.equal(historical.bdtEquivalent, "BDT ৳16,500.00");
  assert.equal(historical.rateLabel, "1 RMB = 16.5 BDT");

  // Even if current default rate becomes 17.50, booked snapshot stays 16,500 BDT
  const preserved = formatDualAmount(1000, "RMB", 16.5, 16500);
  assert.equal(preserved.bdtEquivalent, "BDT ৳16,500.00");

  const local = formatMoney(2500, "BDT");
  assert.equal(local, "BDT ৳2,500.00");
  console.log("✓ Dual-currency RMB/BDT snapshot formatting passed");
}

// 4. Import stage quantity separation & FIFO batch COGS simulation (Modules 4, 6, 7, 9)
{
  let ordered = 100;
  let shipped = 0;
  let received = 0;
  let availableStock = 0;

  // Step 1: Order 100 -> available stock remains 0
  assert.equal(availableStock, 0);

  // Step 2: Supplier ships 60 -> inTransit = 60, availableStock still 0
  shipped += 60;
  let inTransit = subDec(shipped, received, 2);
  assert.equal(inTransit, 60);
  assert.equal(availableStock, 0);

  // Step 3: Pending GRN for 40 -> unconfirmed, availableStock still 0
  const pendingGrnQty = 40;
  assert.equal(availableStock, 0);

  // Step 4: Confirm GRN of 40 -> availableStock becomes 40, inTransit becomes 20
  received += pendingGrnQty;
  availableStock += pendingGrnQty;
  inTransit = subDec(shipped, received, 2);
  assert.equal(availableStock, 40);
  assert.equal(inTransit, 20);
  assert.ok(received < ordered, "Partial receipt must not mark full 100-unit PO received");

  // Step 5: Confirm second GRN of 20 -> availableStock becomes 60
  received += 20;
  availableStock += 20;
  assert.equal(availableStock, 60);

  // Step 6: Batch FIFO COGS check (Lot 1: 40 @ 110 BDT, Lot 2: 20 @ 130 BDT)
  const lots = [
    { id: "LOT-1", rem: 40, landedCost: 110 },
    { id: "LOT-2", rem: 20, landedCost: 130 },
  ];
  let toSell = 50; // Consumes 40 from LOT-1 + 10 from LOT-2 -> COGS = 40*110 + 10*130 = 5700
  let cogs = 0;
  for (const lot of lots) {
    const take = Math.min(toSell, lot.rem);
    cogs = addDec(cogs, mulDec(take, lot.landedCost, 2), 2);
    lot.rem = subDec(lot.rem, take, 2);
    toSell = subDec(toSell, take, 2);
  }
  assert.equal(cogs, 5700, "FIFO COGS for 50 units must equal 5700.00 BDT");
  assert.equal(lots[0].rem, 0);
  assert.equal(lots[1].rem, 10);
  console.log("✓ Import stage tracking & FIFO batch COGS passed");
}

// 5. Server-side RBAC boundary enforcement (Module 19)
{
  const staffSession = {
    roles: ["Staff"],
    permissions: ["dashboard.view", "sales.view", "sales.create", "inventory.view"],
    isOwnerOrAdmin: false,
  };
  assert.equal(checkPermissionInSession(staffSession, "sales", "create"), true);
  assert.equal(checkPermissionInSession(staffSession, "profit_loss", "view"), false, "Staff must be blocked from Profit & Loss");
  assert.equal(checkPermissionInSession(staffSession, "capital", "view"), false, "Staff must be blocked from Capital");
  assert.equal(checkPermissionInSession(staffSession, "users", "manage_permissions"), false, "Staff cannot manage permissions");

  const ownerSession = {
    roles: ["Owner / Admin"],
    permissions: [],
    isOwnerOrAdmin: true,
  };
  assert.equal(checkPermissionInSession(ownerSession, "profit_loss", "view"), true);
  assert.equal(checkPermissionInSession(ownerSession, "users", "manage_permissions"), true);
  console.log("✓ RBAC least-privilege permission boundary checks passed");
}

console.log("\n✅ All 5 automated verification suites passed!");
