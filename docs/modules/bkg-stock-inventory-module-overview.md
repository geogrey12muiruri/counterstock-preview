# Enterprise Inventory Module Specification: Architecture & Core Business Logic

Building an enterprise-grade inventory system for the BKG STOCK application requires translating proven enterprise resource planning (ERP) paradigms into a clean, modern data architecture. The inventory logic detailed in this specification is derived directly from the architectural principles of ERPNext, an established open-source ERP system. This document provides a comprehensive operational blueprint designed for systems architects, software engineers, and AI coding agents building or integrating an inventory engine using Next.js, TypeScript, PostgreSQL, and Prisma ORM.

---

## 1. Core Master Data Architecture & Hierarchical Entities

Master data forms the foundational database schema of the inventory system. Standardizing entities across the organization ensures data integrity, prevents duplicate catalog entries, and enforces strict relational boundaries across all downstream transactional modules.

### Item Master & Classification Schema

In enterprise inventory architecture, the Item Master serves as the single source of truth for all transactional, stock, and accounting operations. An item represents any physical product, raw material, consumable, assembly, or service transacted by the enterprise.

To support complex product catalogs, items are organized using a hierarchical tree structure known as Item Groups. Item Groups use a parent-child relationship (Group Nodes versus Leaf Nodes) that allows high-level categorization (such as Raw Materials or Finished Goods) while permitting detailed sub-categorization (such as Polymer Sheets or Electronic Components).

Key attributes defined on the Item Master include:

- **Identification & Naming**: Unique Item Code (primary identifier), Item Name, and Item Description.
- **Stock Tracking Flags**:
  - `maintain_stock`: A boolean flag determining whether physical inventory is tracked for this item. When enabled, every physical movement generates immutable Stock Ledger Entries. Service items or non-inventoriable fees keep this flag disabled, bypassing stock ledger generation.
  - `include_in_manufacturing`: Indicates whether the item acts as a raw material or component in Bills of Materials (BOM) and manufacturing work orders.
  - `is_fixed_asset`: Flags items tracked as capital assets rather than circulating inventory.
- **Valuation & Pricing Defaults**: Standard Selling Rate, Valuation Rate, Default Valuation Method (FIFO vs. Moving Average), and Default Target Warehouse.
- **Units of Measure (UOM)**: Default Stock UOM (e.g., Numbers, Kilograms, Meters) alongside alternate UOM conversions.
- **Physical & Lifecycle Properties**: Weight per unit, Weight UOM, Shelf Life (in days), Warranty Period, and End-of-Life date.
- **Serial & Batch Management**: Flags defining whether the item is tracked via unique Serial Numbers or Batch Identifiers, along with auto-naming series definitions.
- **Quality Inspection Rules**: Rules specifying whether Quality Inspection is mandatory prior to Purchase Receipts or Delivery Notes, with enforcement modes set to Warn (issue warning on test failure) or Stop (block document submission).

| Item Master Attribute | Data Type / Enum | Functional Purpose in Inventory Logic |
| :--- | :--- | :--- |
| `item_code` | String (Unique Key) | Primary key referenced across all transaction tables. |
| `item_group` | Foreign Key (Tree Node) | Connects item to hierarchical item group tree for reporting and accounting defaults. |
| `stock_uom` | String | Base unit of measure in which all stock balances are recorded in the ledger. |
| `maintain_stock` | Boolean | Toggles physical stock ledger entry (SLE) creation. |
| `valuation_method` | Enum (`FIFO`, `Moving Average`) | Defines the cost algorithm used to evaluate inventory asset value. |
| `has_batch_no` | Boolean | Enforces batch assignment on all stock inward/outward entries. |
| `has_serial_no` | Boolean | Enforces unique serial number tracking per physical unit. |
| `auto_reorder` | Boolean / Table | Enables automated background reordering when projected stock hits threshold. |

### Hierarchical Warehouse Management

In ERPNext's architectural framework, a warehouse is defined broadly as any physical or logical location where inventory resides. Rather than limiting warehouses to single buildings, the system models storage as a hierarchical tree structure. Top-level group nodes represent facilities or plants, while child nodes represent specific rooms, aisles, racks, bins, or virtual locations.

Types of warehouses supported in the architecture include:
- **Stores / Raw Material Warehouses**: Standard inward storage facilities.
- **Work-In-Progress (WIP) Warehouses**: Virtual or physical staging areas holding materials currently undergoing assembly or manufacturing.
- **Transit Warehouses**: Virtual locations used during inter-warehouse transfers to track stock in motion before destination acceptance.
- **Rejected Warehouses**: Segregated locations holding items that failed quality inspection or supplier receipts.
- **Subcontractor Warehouses**: Virtual warehouses representing inventory stationed at external vendor facilities.

Each leaf warehouse node in the tree can be linked directly to a specific Stock Asset account within the Chart of Accounts. This linking allows financial statements to reflect exact warehouse-level stock valuations.

### Units of Measure (UOM) & Multi-UOM Conversion Logic

Inventory balances in the stock ledger must always be stored in a single, standardized Stock UOM. However, procurement and sales frequently occur in alternate UOMs (e.g., buying in Boxes or Pallets and stocking in Numbers).

To handle multi-UOM operations, the item schema maintains a UOM Conversion Table. Each alternate UOM contains a numerical conversion factor:

$$\text{Quantity in Stock UOM} = \text{Quantity in Alternate UOM} \times \text{Conversion Factor}$$

All ledger entries convert transaction quantities back to the Stock UOM before updating stock balance tables and computing valuation rates.

---

## 2. Inventory Accounting & Stock Valuation Engine

Inventory accounting bridges physical material management with the financial general ledger. Modern enterprise systems rely on real-time perpetual inventory systems to maintain continuous alignment between physical stock balances and financial asset accounts.

### Perpetual Inventory System vs. Periodic Inventory

ERPNext employs a Perpetual Inventory System by default. In a traditional periodic system, physical stock counts are conducted at fixed intervals to manually calculate Cost of Goods Sold (COGS) and update asset accounts. 

Under the perpetual inventory framework:
1. Every physical stock movement (inward, outward, or transfer) instantly creates a Stock Ledger Entry (SLE) and a synchronized General Ledger Entry (GLE).
2. The real-time financial value of inventory on the balance sheet always matches the cumulative valuation of stock recorded in physical warehouses.
3. Cost of Goods Sold (COGS) is recognized immediately at the exact moment of delivery or material issue, rather than estimated at month-end.

### General Ledger (GL) Account Synchronization & Financial Flow

To maintain double-entry accounting integrity across all stock transactions, the inventory engine interacts with specific financial accounts in the Chart of Accounts:

- **Stock In Hand / Warehouse Asset Account**: An asset account representing the total monetary value of physical stock stored in warehouses.
- **Stock Received But Not Billed (SRNB)**: A temporary clearing liability account used during purchase receipt processing before the final supplier invoice arrives.
- **Stock Adjustment Account**: An expense account that absorbs valuation differences, physical count variances, and opening stock adjustments.
- **Expenses Included in Valuation**: An expense clearing account used when landed costs (freight, duties, handling) are added to item valuation rates.
- **Cost of Goods Sold (COGS)**: An expense account debited when items are delivered to customers or issued for consumption.

The standard accounting postings for primary inventory movements follow structured debit and credit patterns:

* **Purchase Receipt (Inward Stock)**:
  * Debit: Stock In Hand (Warehouse Asset) — Increments inventory asset value.
  * Credit: Stock Received But Not Billed — Establishes temporary clearing liability.
* **Purchase Invoice (Supplier Billing against Receipt)**:
  * Debit: Stock Received But Not Billed — Nullifies temporary clearing liability.
  * Credit: Supplier Payable — Establishes accounts payable liability.
* **Delivery Note (Outward Sales Shipment)**:
  * Debit: Cost of Goods Sold (COGS Expense) — Recognizes cost expense at item valuation rate.
  * Credit: Stock In Hand (Warehouse Asset) — Decrements inventory asset value.
* **Material Issue (Internal Consumption)**:
  * Debit: Cost of Goods Sold / Expense Account — Charges consumption expense.
  * Credit: Stock In Hand (Warehouse Asset) — Decrements inventory asset value.
* **Material Receipt (Stock Entry / Opening Stock)**:
  * Debit: Stock In Hand (Warehouse Asset) — Increments inventory asset value.
  * Credit: Stock Adjustment Account — Balances difference clearing account.

### Valuation Methods: Mathematical Rules & Mechanisms

ERPNext natively supports two primary valuation methods for fungible inventory—First In, First Out (FIFO) and Moving Average—alongside Actual Cost valuation for serialized items.

#### First In, First Out (FIFO) Valuation
Under the FIFO method, incoming inventory receipts are maintained as an ordered queue of batches, each tagged with its specific inward quantity and purchase rate. When stock is issued or delivered, units are consumed from the oldest available batch in the queue.

For an outward entry of quantity $Q_{\text{out}}$, the Cost of Goods Sold is calculated by summing the valuation of consumed batches:

$$\text{COGS} = \sum_{i=1}^{k} \left( q_i \times r_i \right)$$

Where $q_i$ is the quantity drawn from batch $i$ with historical unit rate $r_i$, such that $\sum q_i = Q_{\text{out}}$.

In inflationary environments where replacement costs rise over time, FIFO assigns older, lower cost rates to COGS, resulting in higher reported balance sheet asset values and higher gross margins.

#### Moving Average Valuation
Under the Moving Average method, the system maintains a single dynamic valuation rate for the item within a warehouse. This rate is recalculated upon every inward transaction (such as a Purchase Receipt or Material Receipt).

When an inward shipment of quantity $Q_{\text{in}}$ at unit rate $R_{\text{in}}$ enters a warehouse holding current stock $Q_{\text{current}}$ at valuation rate $R_{\text{current}}$, the new valuation rate $R_{\text{new}}$ is calculated as:

$$R_{\text{new}} = \frac{\left( Q_{\text{current}} \times R_{\text{current}} \right) + \left( Q_{\text{in}} \times R_{\text{in}} \right)}{Q_{\text{current}} + Q_{\text{in}}}$$

Outward transactions (Delivery Notes, Material Issues) do not alter the valuation rate; they reduce total stock balance while valuing outgoing units at the prevailing moving average rate $R_{\text{new}}$.

#### Serialized Valuation
For items marked with `has_serial_no`, each physical unit possesses a distinct serial identifier. Valuation is calculated based on the actual purchase rate associated with that specific serial number, bypassing queue or averaging estimations.

---

## 3. Stock Transaction Workflows & Movement Engine

All material movements in the system execute through structured stock transactions. Each transaction updates stock balances, enforces validation rules, and generates corresponding ledger entries upon submission.

### Stock Entries: Multi-Purpose Inventory Movements

The Stock Entry document is the fundamental transaction container for internal stock movements. A Stock Entry specifies a Stock Entry Type, defining its purpose and financial behavior:

- **Material Receipt**: Records inward movement of goods into a target warehouse without a Purchase Order (e.g., sample receipts, initial stock loading).
- **Material Issue**: Records outward movement of goods from a source warehouse for internal consumption (e.g., factory consumables, office supplies).
- **Material Transfer**: Transfers stock directly from a source warehouse to a target warehouse within the same company.
- **Material Transfer for Manufacture**: Transfers raw materials from raw material storage to a Work-In-Progress (WIP) warehouse against a production Work Order.
- **Manufacture**: Records the consumption of raw materials from WIP and the receipt of finished goods into a finished goods warehouse based on a Bill of Materials (BOM).
- **Sent to Subcontractor**: Transfers raw materials to a subcontractor's virtual warehouse for external processing.
- **Repack**: Converts bulk items into smaller packaging units or transforms raw inputs into a new item variant, adjusting quantities and rates accordingly.

| Stock Entry Type | Source Warehouse | Target Warehouse | Financial / Ledger Effect |
| :--- | :--- | :--- | :--- |
| `Material Receipt` | None | Required (Stores) | Debit Stock Asset, Credit Stock Adjustment |
| `Material Issue` | Required (Stores) | None | Debit COGS / Expense, Credit Stock Asset |
| `Material Transfer` | Required (Source) | Required (Target) | Debit Target Stock Asset, Credit Source Stock Asset |
| `Manufacture` | Required (WIP) | Required (FG) | Debit FG Stock Asset, Credit WIP Stock Asset |
| `Repack` | Required (Bulk) | Required (Packed) | Reallocates stock value from source item to target item |

### Purchase Receipts & Landed Cost Vouchers (LCV)

A Purchase Receipt (also known as a Goods Received Note or GRN) records the physical receipt of ordered items from a supplier. Created against a Purchase Order or standalone, it performs key validation logic:

1. **Warehouse Assignment**: Divides incoming line items between an Accepted Warehouse and a Rejected Warehouse based on quality inspection outcomes.
2. **Over-Receipt Allowance**: Enforces tolerance limits configured in Stock Settings (e.g., 10% over-delivery allowance) to allow receiving quantities slightly exceeding the original Purchase Order volume up to an approved limit.
3. **Stock Ledger & Clearing Posting**: Increments accepted warehouse stock and credits the temporary Stock Received But Not Billed account.

#### Landed Cost Vouchers (LCV)
The true cost of acquired inventory includes not only the vendor invoice price but also ancillary expenses such as sea freight, customs duties, port handling, and inland transportation. In ERPNext, Landed Cost Vouchers allow organizations to allocate these third-party expenses directly into item valuation rates.

Landed Cost Vouchers pull submitted Purchase Receipts and distribute additional expense accounts across line items based on three distribution strategies:
- **Distribute by Quantity**: Expense allocated proportionally based on item unit count.
- **Distribute by Amount**: Expense allocated proportionally based on item base monetary value.
- **Distribute Manually**: Expense allocated via explicit user-defined amounts per line item.

When a Landed Cost Voucher is submitted, the system recalculates the valuation rate of the received items, updating historical stock ledger entries and posting a General Ledger Entry:

$$\text{Debit: Stock In Hand (Warehouse Asset)} \quad \text{and} \quad \text{Credit: Expense Included in Valuation}$$

### Delivery Notes, Pick Lists & Packing Slips

The sales fulfillment lifecycle transitions inventory from internal storage to the customer through three integrated documents:

1. **Pick List**: Generated from pending Sales Orders, Work Orders, or Material Requests, a Pick List acts as an operational routing slip for warehouse personnel. Calling the location selection logic (`get_item_locations`), the Pick List identifies specific warehouse bins holding required stock based on available quantity and expiration dates. Submitting a Pick List updates item picking status without executing final stock ledger postings.
2. **Delivery Note**: The primary outward fulfillment transaction. Submitted when goods depart the warehouse, a Delivery Note:
   - Decrements physical stock balance in the source warehouse.
   - Calculates Cost of Goods Sold (COGS) based on the active valuation method (FIFO or Moving Average).
   - Credits Stock In Hand and debits COGS in the General Ledger.
   - Updates the fulfilled quantity on linked Sales Orders.
3. **Packing Slip**: Created from a draft Delivery Note, a Packing Slip organizes items into physical shipping packages. It assigns package range numbers (e.g., Box 1 of 3), computes package Net Weight (sum of item weights), and records Package Gross Weight (including packaging materials and container tare weight).

### Internal Inter-Warehouse Transfers via Invoices

In scenarios where inter-warehouse stock transfers must comply with statutory tax requirements or generate formal shipping documentation, standard Stock Entries may be insufficient. 

ERPNext supports executing transfers via standard sales and purchase transactions:
- **Internal Customer & Supplier Setup**: The enterprise configures an Internal Customer and Internal Supplier record linked to the same company entity.
- **Delivery Note / Sales Invoice Transfer**: A Delivery Note created for an Internal Customer specifies both a Source Warehouse and a Target Warehouse (or In-Transit Warehouse). Submitting the document transfers inventory into transit while posting tax lines.
- **Purchase Receipt / Purchase Invoice Receiving**: The receiving facility creates an internal Purchase Receipt against the internal delivery, moving stock from the In-Transit Warehouse into the final Accepted Warehouse, balancing accounts through an Inter-Warehouse Transfer / Unrealized Profit and Loss Account.

### Returns Logic: Sales & Purchase Returns

Handling inventory returns requires maintaining strict traceability to original cost structures while reversing stock ledger and accounting entries.

#### Purchase Returns (Supplier Returns)
A Purchase Return is executed by creating a Purchase Receipt with the `is_return` flag enabled, linked to the original Purchase Receipt.
- Physical stock in the accepted warehouse is decremented.
- The transaction applies the original purchase valuation rate to ensure stock value is reduced accurately.
- In the General Ledger, Stock In Hand is credited and Stock Received But Not Billed (or Supplier Payable) is debited.
- The status of the original Purchase Receipt updates to "Return Issued" when 100% of items are returned.

#### Sales Returns (Customer Returns)
A Sales Return is executed by creating a Delivery Note with the `is_return` flag enabled, linked to the original Delivery Note or Sales Invoice.
- Physical stock in the target warehouse is incremented.
- The inventory is re-entered into stock at the exact valuation rate used during its original delivery, preventing artificial distortions in moving average rates or FIFO queues.
- In the General Ledger, Stock In Hand is debited and COGS is credited.

---

## 4. Stock Reconciliation, Opening Balances & Historical Integrity

Migrating legacy inventory data or correcting physical count discrepancies requires dedicated reconciliation logic capable of overriding system balances while protecting audit history.

### Opening Stock Migration Strategy

During system implementation, establishing initial stock levels as of a specific cut-off date is achieved using two mechanisms:
1. **Stock Entry (Material Receipt)**: Used for initial stock setup, populating item quantities, warehouses, and valuation rates.
2. **Stock Reconciliation (Purpose = Opening Stock)**: A streamlined tool designed for bulk CSV data imports representing closing balances from legacy software. Opening entries balance against a temporary Opening Stock Reconciliation Account.

### Physical Stock Reconciliation Mechanism

Periodic physical inventory counts often reveal variances between system balances and physical shelf counts due to shrinkage, damage, or unrecorded movements.

The Stock Reconciliation document forces system stock balances and valuation rates to match physical counts as of a specific posting date and time. When submitted:
- The system calculates the quantity and value difference between current system stock and physical count.
- Stock Ledger Entries are generated to adjust system balances to target counts.
- Financial variance is debited or credited to the default Stock Adjustment Account.

### Historical Stock Freeze & Reconciliation Lock Rules

Maintaining ledger integrity requires strict rules governing backdated transactions (transactions entered with a posting timestamp prior to existing entries).

#### Reconciliation Post-Locking Rule
When a Stock Reconciliation is submitted and posted at timestamp $T_{\text{recon}}$, it establishes an immutable stock balance lock for that item and warehouse at $T_{\text{recon}}$. 

If a user subsequently posts a backdated transaction (e.g., a delayed Purchase Receipt) at timestamp $T_{\text{backdated}} < T_{\text{recon}}$:
- The system recalculates historical stock balances and valuation rates for the period between $T_{\text{backdated}}$ and $T_{\text{recon}}$.
- However, the stock balance and valuation rate at and after $T_{\text{recon}}$ remain strictly locked to the reconciled values established by the Stock Reconciliation. The backdated entry does not overwrite or alter stock positions beyond the reconciliation boundary.

#### Freeze Historical Stock Transactions
To prevent unauthorized alterations to closed financial periods, Stock Settings provides a Historical Stock Freeze rule. System administrators can set a threshold date; any transaction created or modified with a posting date prior to the freeze threshold is rejected, unless executed by an authorized user role (e.g., Stock Manager).

---

## 5. Advanced Warehouse Logistics & Inventory Planning

Beyond basic tracking, enterprise inventory systems incorporate automated rules to optimize space utilization, streamline picking routes, and prevent stockouts.

### Put-away Rules & Capacity Management

A Put-away Rule defines an automated warehouse assignment strategy for incoming inventory. In large logistics facilities with multiple sub-warehouses or rack locations, put-away rules automatically guide warehouse operators on where to store received goods based on capacity limits and location priority.

Key parameters configured in a Put-away Rule include:
- **Item & Warehouse Linkage**: Maps a specific item to a candidate destination warehouse.
- **Capacity Definition**: Defines maximum storage capacity for the item in that warehouse, expressed in Stock UOM or alternate UOMs.
- **Priority Ranking**: Numeric assignment (where 1 represents the highest priority).

#### Automated Put-away Allocation Logic
When a Purchase Receipt or Stock Entry is created with `apply_put_away_rule` enabled, the allocation engine executes the following algorithm:

1. Retrieves all active Put-away Rules for the incoming item, sorted ascending by Priority Ranking.
2. Queries current stock levels in each candidate warehouse.
3. Calculates available capacity per warehouse: $\text{Capacity}_{\text{avail}} = \text{Capacity}_{\text{max}} - \text{Stock}_{\text{current}}$.
4. Iteratively allocates the incoming shipment quantity to the highest-priority warehouse until its capacity is reached, automatically splitting remaining quantities into lower-priority candidate warehouses.

### Automated Reorder System & Replenishment Logic

To prevent stockouts without tying up excess working capital in overstock, the inventory module implements an automated auto-reorder engine.

#### Projected Inventory Mathematics
Inventory replenishment decisions are governed not merely by current physical stock, but by Projected Inventory. The projected inventory formula accounts for expected inflows and committed outflows:

$$\text{Projected Qty} = \text{Actual Qty} + \text{Planned Qty} + \text{Requested Qty} + \text{Ordered Qty} - \text{Reserved Qty}$$

Where:
- **Actual Qty**: Physical stock currently present in the warehouse.
- **Planned Qty**: Unfulfilled work order quantities required for manufacturing assembly.
- **Requested Qty**: Quantities requested via approved Material Requests but not yet ordered.
- **Ordered Qty**: Quantities ordered from suppliers via open Purchase Orders but not yet received.
- **Reserved Qty**: Quantities committed to open sales orders but not yet delivered.

> **Projected Inventory Definition**: The planning engine evaluates item availability using the composite equation:
> $$\text{Projected Qty} = \text{Actual Stock} + \text{Planned Production} + \text{Requested Procurement} + \text{Ordered Inflow} - \text{Reserved Outflow}$$

#### Auto-Reorder Execution Workflow
1. **Threshold Configuration**: On the Item Master, individual reorder rules are configured per warehouse, setting a Reorder Level (minimum threshold based on lead time and daily consumption) and a Reorder Quantity (optimal order volume based on minimum order quantities and holding costs).
2. **Automated Scheduler**: A daily background process evaluates the Projected Inventory across configured warehouses.
3. **Material Request Generation**: If $\text{Projected Qty} \le \text{Reorder Level}$, the system automatically generates a Material Request (type set to Purchase, Material Transfer, or Manufacture based on item defaults).
4. **Notification**: System administrators and Stock Managers receive automated alerts detailing created material requests or any execution errors.

---

## 6. Reporting, Auditing & Data Integrity Architecture

A robust inventory system must provide full auditability, enabling accountants and auditors to trace every financial figure back to physical stock movements.

### Primary Inventory Reports & Dashboards

- **Stock Ledger Report**: A chronological, immutable log listing every Stock Ledger Entry (SLE). Displays posting timestamp, voucher type, voucher number, item, warehouse, inward/outward quantity, resulting balance quantity, unit valuation rate, and resulting total stock value.
- **Stock Balance Report**: Provides a point-in-time snapshot of inventory positions. Summarizes opening balance, inward quantity, outward quantity, closing balance quantity, and total valuation value for specified items and warehouses over a date range.
- **Quick Stock Balance**: A real-time lookup utility that instantly returns current stock balance and valuation for any item-warehouse combination as of a selected date.
- **Stock Projected Quantity Report**: Displays real-time breakdown of Actual, Planned, Requested, Ordered, Reserved, and Projected quantities across warehouses to assist procurement planning.
- **Delivery Note & Purchase Receipt Trends**: Periodic reports (monthly, quarterly, yearly) analyzing inward and outward movement volumes and monetary values by item group, supplier, customer, or territory.
- **Item Shortage Report**: Filters catalog items whose projected inventory has fallen below defined reorder levels, highlighting urgent replenishment requirements.
- **Batchwise Balance History**: Provides complete lot traceability, displaying opening, purchased, sold, and balance quantities per batch and serial number.

### Stock Ledger vs. General Ledger Reconciliation

In a perpetual inventory architecture, discrepancies can occasionally arise between the physical stock asset valuation reported in the Stock Ledger and the account balance recorded in the General Ledger (e.g., due to manual journal entries posted directly to stock asset accounts).

The Stock Ledger vs. General Ledger Reconciliation Report compares:
1. Cumulative valuation total from Stock Ledger Entries for a warehouse.
2. Balance sheet account balance of the linked Stock Asset GL account.

If a variance is detected, the report isolates non-system manual journal entries, enabling accountants to post correcting adjustment entries and maintain strict financial compliance.

---

## 7. Next.js, TypeScript & Prisma Implementation Guidelines for BKG STOCK

To assist AI coding agents and engineering teams integrating this logic into the Next.js, TypeScript, PostgreSQL, and Prisma ORM stack of BKG STOCK, this section outlines data modeling and service layer architectural patterns.

### Recommended Prisma Data Schema Architecture

```prisma
// Core Item Master Schema
model Item {
  id                    String                @id @default(uuid())
  itemCode              String                @unique @map("item_code")
  itemName              String                @map("item_name")
  itemGroupId           String                @map("item_group_id")
  stockUom              String                @map("stock_uom")
  maintainStock         Boolean               @default(true) @map("maintain_stock")
  valuationMethod       ValuationMethod       @default(FIFO) @map("valuation_method")
  standardSellingRate   Decimal?              @db.Decimal(18, 4) @map("standard_selling_rate")
  valuationRate         Decimal?              @db.Decimal(18, 4) @map("valuation_rate")
  hasBatchNo            Boolean               @default(false) @map("has_batch_no")
  hasSerialNo           Boolean               @default(false) @map("has_serial_no")
  
  itemGroup             ItemGroup             @relation(fields: [itemGroupId], references: [id])
  uomConversions        UomConversion[]
  stockLedgerEntries    StockLedgerEntry[]
  reorderRules          ItemReorderRule[]

  createdAt             DateTime              @default(now()) @map("created_at")
  updatedAt             DateTime              @updatedAt @map("updated_at")

  @@map("items")
}

enum ValuationMethod {
  FIFO
  MOVING_AVERAGE
}

// Hierarchical Warehouse Schema
model Warehouse {
  id                    String                @id @default(uuid())
  name                  String
  parentId              String?               @map("parent_id")
  isGroup               Boolean               @default(false) @map("is_group")
  warehouseType         String?               @map("warehouse_type")
  accountCode           String?               @map("account_code")
  
  parent                Warehouse?            @relation("WarehouseHierarchy", fields: [parentId], references: [id])
  children              Warehouse[]           @relation("WarehouseHierarchy")
  stockLedgerEntries    StockLedgerEntry[]

  @@map("warehouses")
}

// Immutable Stock Ledger Entry (SLE) Table
model StockLedgerEntry {
  id                    String                @id @default(uuid())
  postingTimestamp      DateTime              @map("posting_timestamp")
  itemId                String                @map("item_id")
  warehouseId           String                @map("warehouse_id")
  voucherType           VoucherType           @map("voucher_type")
  voucherNo             String                @map("voucher_no")
  actualQty             Decimal               @db.Decimal(18, 4) @map("actual_qty")
  qtyAfterTransaction   Decimal               @db.Decimal(18, 4) @map("qty_after_transaction")
  valuationRate         Decimal               @db.Decimal(18, 4) @map("valuation_rate")
  stockValue            Decimal               @db.Decimal(18, 4) @map("stock_value")
  batchNo               String?               @map("batch_no")
  serialNo              String?               @map("serial_no")
  isCancelled           Boolean               @default(false) @map("is_cancelled")

  item                  Item                  @relation(fields: [itemId], references: [id])
  warehouse             Warehouse             @relation(fields: [warehouseId], references: [id])

  @@index([itemId, warehouseId, postingTimestamp])
  @@map("stock_ledger_entries")
}

enum VoucherType {
  STOCK_ENTRY
  PURCHASE_RECEIPT
  DELIVERY_NOTE
  STOCK_RECONCILIATION
}
```

### Transaction Processing & Concurrency Principles

1. **Database Transactions (`prisma.$transaction`)**: All stock movements (e.g., submitting a Delivery Note) must execute within a strict Prisma transaction block. The service layer must create the Stock Ledger Entry (SLE), update physical warehouse stock balances, post corresponding General Ledger Entries (GLE), and update parent document statuses atomically.
2. **Immutability of Stock Ledger Entries**: Stock Ledger Entries should never be updated directly for historical changes. Cancellations or returns must append new reversing SLE rows (with negative `actualQty` or reversed source/target warehouses) to preserve an accurate audit trail.
3. **Arbitrary-Precision Math Handling**: Financial rates, stock quantities, and conversion factors must be handled using PostgreSQL `Decimal` types (e.g., `Decimal(18, 4)`) and TypeScript arbitrary-precision math libraries (such as `decimal.js`) to prevent floating-point rounding errors in FIFO queue calculations or moving average updates.
