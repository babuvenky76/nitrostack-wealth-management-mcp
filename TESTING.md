# Testing Guide — Wealth Management MCP

Follow these steps to verify the server and tools before deployment.

---

## 1. Prerequisites

- **Node.js 18+** — `node -v`
- **MongoDB** — either:
  - **Docker (Colima):** `colima start && docker compose up -d` (MongoDB on port 27018), or
  - **MongoDB Atlas:** set `MONGODB_ATLAS_URI` in `.env` to your full SRV connection string.

---

## 2. Install and Configure

```bash
npm install
cp .env.example.txt .env
```

Edit `.env`:

- **Local/Docker:** set `MONGODB_URI=mongodb://127.0.0.1:27018/mcp_wealth`
- **Atlas:** set `MONGODB_ATLAS_URI=mongodb+srv://<user>:<password>@...` (takes priority)

---

## 3. Seed the Database

```bash
npm run seed:portfolios
```

Seeds four collections: `portfolios`, `governing_rules`, `search_synonyms`, `investment_research`.

---

## 4. Build

```bash
npm run build
```

---

## 5. Start the Server

```bash
npm start
```

---

## 6. Test with NitroStack Studio

Open **NitroStack Studio**, connect to this MCP server, and select **Wealth Portfolio Manager**.

### 6.1 List Customers

- **Action:** `List Customers — Browse all client portfolios with search & filters`
- **Client ID:** _(leave blank)_
- **Expected:** Customer dashboard with 3 clients; search and filter controls in the widget.

### 6.2 Health Analysis

- **Action:** `Health Analysis — Allocation drift, AI recommendations & governing rules`
- **Client ID:** `client-IND-001`
- **Expected:** Portfolio breakdown with health score, asset allocations, drift status, and governing rules.

### 6.3 Simulate Rebalance

- **Action:** `Simulate Rebalance — Adjust targets, validate & model optimal trades`
- **Client ID:** `client-IND-001`
- **Expected:** Proposed trades (buy/sell) with quantities and projected health score improvement.

### 6.4 Execute Rebalance

- **Action:** `Execute Rebalance — Confirm and fill rebalance orders`
- **Client ID:** `client-IND-001`
- **Expected:** Confirmation that orders were filled. This action requires Manager clearance and is rate-limited.

### 6.5 Smart Research

- **Action:** `Smart Research — AI-powered investment research via MongoDB vector search`
- **Client ID:** _(leave blank)_
- **Expected:** Research panel with search bar. Try queries like "inflation hedging" or "tech sector outlook".

### 6.6 Error Cases

- Select any action requiring Client ID but leave it blank → should show a warning with available client IDs.
- Enter `client-UNKNOWN` → should show "not found" with suggestions.

---

## 7. Pre-Deployment Checklist

- [ ] `npm install` completes without errors
- [ ] `npm run seed:portfolios` seeds all collections successfully
- [ ] `npm run build` compiles without errors
- [ ] Server starts with `npm start`
- [ ] All 5 actions work correctly in NitroStack Studio
- [ ] `.env` is **not** committed (listed in `.gitignore`)
- [ ] No hardcoded secrets in source files
