# Restaurant — Kitchen KOT Printer Setup Guide

**Goal:** when a captain sends an order from their phone, the **KOT prints automatically** on a
thermal printer in the **kitchen**.

**How it works:**

```
Captain's phone ──(internet)──► Restaurant POS (online)
                                     │  saves a "KOT job"
Manager PC (manager room) ◄──────────┘  checks every 2 seconds
        │
        └──(restaurant network)──► Kitchen printer (Ethernet cable) ──► KOT prints
```

- The **manager PC** and the **kitchen printer** do **not** need to be near each other.
  They only need to be on the **same network** (same router / same Wi-Fi system).
- The printer is connected with an **Ethernet (LAN) cable** — the most reliable way.

> **Two parts:**
> - **Steps 1–7** = hardware and network. You do these at the restaurant. No software needed.
> - **Step 8** = installing the KOT print program on the manager PC (the program is ready,
>   in the `print-agent` folder of the POS code).

---

## ✅ Quick checklist (print this page)

| # | Task | Done |
|---|------|------|
| 1 | Bought printer, cable(s), paper (and router 2 / mesh if needed) | ☐ |
| 2 | Printer placed in the kitchen, paper loaded | ☐ |
| 3 | Network to the kitchen ready (cable / router 2 / mesh) | ☐ |
| 4 | Printer connected with LAN cable, self-test page printed | ☐ |
| 5 | Printer IP noted and **fixed** (DHCP reservation) | ☐ |
| 6 | Manager PC: same network, `ping` works, sleep = Never | ☐ |
| 7 | **Test print from the manager PC works** (PowerShell test) | ☐ |
| 8 | KOT print program installed and Kitchen Mode switched to Printer | ☐ |
| 9 | Final tests passed | ☐ |

---

## Step 0 — Before you go to the restaurant

Take these with you / find them out first:

- [ ] **Router login** — usually on a sticker under the router (address like `192.168.1.1`,
      username, password). If it's a Jio / Airtel / BSNL router, the sticker or the internet
      provider has it.
- [ ] **Wi-Fi name and password** of the restaurant.
- [ ] The **printer's box and manual** (or the model number to search online).
- [ ] A **phone** to take photos of the self-test page and the router settings.
- [ ] Access to the **manager PC** (Windows login).

---

## Step 1 — What to buy

| Item | Details | Required? |
|------|---------|-----------|
| **Thermal receipt printer** | **80 mm (3-inch)**, with **LAN / Ethernet port**, **ESC/POS**, **auto-cutter**. Brands: TVS, Epson, Xprinter, Posiflex, Rugtek. The box or spec sheet must say **"LAN" or "Ethernet"**. | ✅ Yes |
| **80 mm thermal paper rolls** | Keep 5–10 spare rolls in the kitchen. | ✅ Yes |
| **LAN cable (Cat6)** | Short (1–2 m) if router 2 is near the kitchen. Long if you run it from the main router (works up to 100 m). Ask a network/electrical shop to fit plugs (RJ45). | ✅ Yes |
| **Router 2** *or* **mesh Wi-Fi set** | Only if the main router is far from the kitchen. Must have a free **LAN port** for the printer. | If needed |
| **UPS** | For the main router and manager PC, so a power cut doesn't stop KOTs. | Recommended |

> **Ask the seller:** "Does this printer support network printing on **port 9100 (RAW / ESC/POS)**?"
> Almost all LAN receipt printers do — just confirm.

---

## Step 2 — Put the printer in the kitchen

1. Choose a **dry place**, away from the stove, steam, sink and oil — e.g. a **wall shelf near
   the pass** where the chef can see it.
2. Leave space in **front** of the printer for the paper to come out.
3. Connect the **power adapter** and plug it into a socket (UPS socket if possible).
4. **Load the paper:** open the cover, put the roll in (the shiny/printing side usually faces
   **up/out** — check the picture inside the cover), pull a little paper out, close the cover.

---

## Step 3 — Get the network to the kitchen

Pick **one** option.

### Option A — One long cable from the main router ✅ simplest if possible

```
Main router  ──[LAN port]──────── long Cat6 cable ────────►  Printer (kitchen)
```

- Plug one end into a **LAN port** of the main router (usually yellow, numbered 1–4).
- **Do not** use the **WAN / Internet** port (usually blue).
- Run the cable along the wall/ceiling (use clips or a conduit pipe; keep it away from heat and water).

➡ Go to **Step 4**.

### Option B — Router 2 near the kitchen (as an "Access Point") ✅ reliable

```
Main router ──[LAN]── cable ──[LAN]── Router 2 (near kitchen) ──[LAN]── short cable ── Printer
```

Set up **Router 2 before connecting it** to the main router:

1. Reset router 2 to factory settings (hold the RESET pin ~10 seconds).
2. Connect a laptop/PC to router 2 with a cable (or its default Wi-Fi). Open its address in a
   browser (on the sticker, e.g. `192.168.0.1` or `192.168.1.1`) and log in.
3. If there is an **"Operation Mode" → "Access Point"** option → **choose it**. Done — skip to step 7.
4. If there is no Access Point mode, set it by hand:
   - **LAN IP address:** `192.168.1.2` (same first three numbers as the main router, last number not used by anything else).
   - **DHCP server:** **OFF / Disable**.
5. **Wi-Fi name (SSID) and password:** the **same as the main router** (so phones roam between them).
6. **Save / Reboot**.
7. Now connect: cable from a **LAN port of the main router** → a **LAN port of router 2**.
   **Never use router 2's WAN / Internet port.**
8. Connect the printer to another **LAN port of router 2** with the short cable.

➡ Go to **Step 4**.

### Option C — Mesh Wi-Fi set (e.g. TP-Link Deco, Tenda Nova, Mercusys Halo) ✅ no long cable

1. Set up the mesh using its mobile app (follow the app). The **first unit** connects to the
   main router (or replaces it), the **second unit** goes **near the kitchen**.
2. In the mesh app, make sure it runs in **"Access Point / Bridge" mode** if it is connected
   behind the main router (so it stays on the same network `192.168.1.x`).
3. Plug the printer into the **LAN port of the kitchen unit**.

➡ Go to **Step 4**.

> ### ⚠️ The most common mistake
> Plugging router 2 into its **WAN / Internet** port with normal settings creates a **second,
> separate network** (e.g. `192.168.0.x`). Internet still works, but the **manager PC can't
> reach the printer**. Always: **LAN-to-LAN, DHCP off** (or Access Point / Bridge mode).

---

## Step 4 — Find the printer's IP address (self-test page)

1. Make sure the printer is **connected with the LAN cable** and the router is on.
2. **Switch the printer OFF.**
3. **Hold the FEED button** and **switch it ON**. Keep holding for 2–3 seconds, then release.
   *(If this doesn't work, check the manual: "self-test" or "configuration page".)*
4. A page prints with settings. Find:
   - **IP address** — e.g. `192.168.1.87`
   - **MAC address** — e.g. `00:11:62:AB:CD:EF`
5. 📸 **Take a photo of this page.**

**Check:** the IP must start with the **same three numbers** as the manager PC
(the manager PC is usually `192.168.1.x`).

| Printer IP shows | Meaning | What to do |
|---|---|---|
| `192.168.1.something` | ✅ Correct network | Go to Step 5 |
| `192.168.0.x`, `192.168.123.x`, `10.x.x.x` etc. | ❌ Different network | Router 2 is set up wrong (see the ⚠️ box in Step 3) **or** the printer has an old fixed IP — set it with the printer's setup tool (see below) |
| `0.0.0.0` or no IP | ❌ Not connected | Check cable, try another LAN port, restart printer |

**Printer has a wrong fixed IP?** Use the maker's setup tool (download from their website, e.g.
"TVS printer utility" / "Epson TM Utility" / "Xprinter Net setting tool"), connect the printer to
a PC with USB, and set:
- **IP:** `192.168.1.50` (or any free number), **Subnet mask:** `255.255.255.0`,
  **Gateway:** `192.168.1.1` (your main router's address).

---

## Step 5 — Fix the printer's IP so it never changes

The print program will always send KOTs to one address, so the printer's IP **must not change**.

**Best way — DHCP reservation in the main router:**
1. On any PC/phone on the restaurant Wi-Fi, open the main router's address (e.g. `192.168.1.1`) and log in.
2. Find: **DHCP → Address Reservation** (TP-Link), **LAN → DHCP Reservation / Static Lease**,
   **Bind IP & MAC** (Tenda), **"Reserved IP"** (Jio/Airtel). Names differ by brand.
3. **Add:** the printer's **MAC address** (from the self-test page) → IP e.g. **`192.168.1.50`**.
4. **Save**, then **restart the printer**.
5. Print the self-test page again → it should now show **`192.168.1.50`**.

**Other way:** set a fixed IP on the printer itself with its setup tool (end of Step 4).

📝 **Write it down:** Printer IP = `192.168.1.____`

---

## Step 6 — Prepare the manager PC

1. **Same network:** the manager PC must be connected to the **restaurant router** (Wi-Fi or cable),
   **not** a mobile hotspot.
2. **Check the PC's IP:** press `Windows + R`, type `cmd`, press Enter, then type:
   ```
   ipconfig
   ```
   Look at **IPv4 Address** — it should be `192.168.1.x`.
3. **Check it can reach the printer** (use your printer's IP):
   ```
   ping 192.168.1.50
   ```
   - ✅ `Reply from 192.168.1.50 ...` → network is ready.
   - ❌ `Request timed out` / `Destination host unreachable` → see **Troubleshooting**.
4. **Never sleep:** Settings → System → **Power** (or Power & battery) → **Screen and sleep** →
   "When plugged in, put my device to sleep after" → **Never**.
   *(The screen may turn off — that's fine. The PC must not sleep.)*
5. **Windows Update:** Settings → Windows Update → **Advanced options → Active hours** →
   set to restaurant hours (e.g. 10:00–23:59), so it never restarts during service.
6. **Node.js** (needed for the print program, Step 8): open `cmd` and type `node -v`.
   - Shows a version like `v22.x.x` → ✅ installed.
   - Error → install the **LTS** version from **nodejs.org** (Next → Next → Finish).

---

## Step 7 — Test print from the manager PC (no software needed)

This proves the PC can print to the kitchen printer **before** the KOT software is installed.

1. On the manager PC, click Start, type **PowerShell**, open **Windows PowerShell**.
2. Copy-paste this **whole block** (change the IP on the first line to your printer's IP),
   press **Enter**:

```powershell
$ip = "192.168.1.50"
$esc = [byte[]](0x1B,0x40, 0x1B,0x61,0x01, 0x1D,0x21,0x11)
$big = [Text.Encoding]::ASCII.GetBytes("KOT`nTEST KOT`n")
$normal = [byte[]](0x1D,0x21,0x00) + [Text.Encoding]::ASCII.GetBytes("Kitchen printer is working!`n" + (Get-Date).ToString("dd-MM-yyyy hh:mm tt") + "`n`n`n`n")
$cut = [byte[]](0x1D,0x56,0x42,0x00)
$data = $esc + $big + $normal + $cut
$client = New-Object System.Net.Sockets.TcpClient($ip, 9100)
$stream = $client.GetStream(); $stream.Write($data, 0, $data.Length); $stream.Flush(); $client.Close()
"Sent to $ip"
```

3. ✅ In the kitchen, a slip prints: **KOT — TEST KOT — Kitchen printer is working!** and the paper is cut.
4. ❌ Red error like *"No connection could be made"* → the printer doesn't accept port 9100,
   or the IP is wrong → see **Troubleshooting**.

**If Step 7 works, everything at the restaurant is ready.** 🎉
📸 Send a photo of the test slip and the self-test page to Claude.

---

## Step 8 — Install the KOT print program

> The database part is already set up. Full details: `print-agent/README.md`.

1. **POS → Settings → Kitchen → **Set up the kitchen printer**** (log in as admin):
   - **Printer IP address:** e.g. `192.168.1.50` (from Step 5), **Paper:** 80 mm, **Copies:** 1 → **Save Printer**.
   - Click **Create print key** → **Copy** it (shown only once; keep it in WhatsApp-to-self or a note for now).
2. On the manager PC, copy the **`print-agent`** folder from the GitHub repo
   (`your-github/restaurant-pos`) to **`C:\POS\print-agent`**.
3. In that folder, copy **`config.example.json`** → **`config.json`** and open it in Notepad:
   - `"posUrl"`: your live POS link, e.g. `"https://your-pos-site.com"` (no `/` at the end)
   - `"printKey"`: paste the print key
   - leave the rest as it is → **Save**.
4. **Test once:** in the folder, click the address bar, type `cmd`, press Enter, then run:
   ```
   node agent.mjs
   ```
   It shows `Restaurant KOT print program started`. Now in POS Settings → Kitchen ("Set up the kitchen printer") click
   **Test Print** → a **TEST PRINT** slip comes out in the kitchen and the window shows
   `Printed TEST KOT`. Press **Ctrl + C** to close it.
5. **Install for good:** double-click **`install-startup.cmd`** → "Done".
   It now runs hidden and starts by itself every time Windows starts.
6. POS → Settings → Kitchen (printer setup) shows **🟢 Print program connected · a few sec ago**.
7. **Switch printing on:** POS → Settings → **Kitchen Mode** → choose **🖨️ Thermal Printer**
   (slips only) or **Both** (slips + kitchen tablet). Until you do this the POS stays on
   **📱 Kitchen Tablet** and prints nothing. To stop printing (printer broken), choose Kitchen Tablet.

## Step 9 — Final tests (after Step 8)

| # | Test | Expected result | ✔ |
|---|------|-----------------|---|
| 1 | Captain sends a new order from a phone | **KOT** prints in the kitchen in 2–4 seconds | ☐ |
| 2 | Captain adds dishes to the same table | **ADDITIONAL KOT** with only the new dishes | ☐ |
| 3 | Manager cancels a dish | **CANCELLED** KOT prints | ☐ |
| 4 | Order on merged tables (e.g. T1.2 + T7.1) | KOT shows both tables and "for T7.1" on dishes | ☐ |
| 5 | Takeaway order | KOT shows **PARCEL** and token | ☐ |
| 6 | **Switch printer OFF**, send an order, switch ON | Admin shows "KOT waiting…", then it **prints automatically** | ☐ |
| 7 | **Restart the manager PC** | Program starts by itself; waiting KOTs print | ☐ |
| 8 | Admin → Orders → **Reprint KOT** | Same KOT prints again | ☐ |

---

## 🔧 Troubleshooting

| Problem | Check / Fix |
|---|---|
| `ping` → **Request timed out** | Printer on? Cable plugged into a **LAN** port (not WAN)? Printer IP and PC IP start with the same 3 numbers? Router 2 in Access Point mode / DHCP off? |
| Printer IP is `192.168.0.x` but PC is `192.168.1.x` | Router 2 is creating its own network → redo **Step 3, Option B** (LAN-to-LAN, DHCP off). |
| Ping works but **Step 7 test doesn't print** | Printer may not accept port 9100 → check printer's network settings/manual ("RAW", "9100", "Socket"); try the maker's setup tool to enable it. |
| Prints **strange symbols** | Printer is not in ESC/POS mode → check its setup tool / manual. |
| Prints but **doesn't cut** | Printer has no auto-cutter or cutter is off → OK to tear by hand, or enable cutter in its settings. |
| Worked yesterday, not today | Printer IP changed → do **Step 5** (DHCP reservation). Or the manager PC slept / was shut down. |
| Paper comes out **blank** | Roll is upside down → flip it (thermal side must face the print head). |
| Power cut | Router + PC on UPS. KOTs wait and print once everything is back on. |

---

## 🧑‍🍳 Daily routine for staff (after setup)

1. **Switch on the manager PC** before service (it can stay locked).
2. Check the kitchen printer is **ON** and has **paper** (keep spare rolls nearby).
3. If a KOT doesn't print: check paper/power → it prints automatically once fixed. Meanwhile,
   the **Kitchen screen** (tablet) still shows every order.

---

## 📝 Fill in at the restaurant (send to Claude)

| Item | Value |
|------|-------|
| Printer brand & model | |
| Paper width (80 / 58 mm) | |
| Printer IP address (fixed) | 192.168.1.____ |
| Printer MAC address | |
| Network option used (A cable / B router 2 / C mesh) | |
| Main router brand & model | |
| Router 2 / mesh brand & model (if any) | |
| Manager PC IP address | 192.168.1.____ |
| `ping` to printer works? (yes/no) | |
| Step 7 test print worked? (yes/no) | |
| How many kitchen printers? (1 or more, e.g. Tandoor / Chinese / Bar) | |
| Print KOT for cancelled dishes? (yes/no) | |
| Copies per KOT | |
