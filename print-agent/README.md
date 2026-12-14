# Restaurant KOT print program (manager PC)

Prints kitchen KOTs on the network thermal printer. It runs in the background on the manager
PC, asks the POS for new KOTs every 2 seconds and sends them to the printer (port 9100, ESC/POS).

- **Nothing to install except Node.js** (no `npm install`).
- A KOT that can't print (printer off, paper out, cable out) **waits** and prints automatically
  once the printer is back, in the same order.
- It uses its own **print key**, not the database keys. The key can only fetch and mark KOTs.

## Files

| File | What it is |
|------|------------|
| `agent.mjs` | The program |
| `kot-format.mjs` | KOT layout and printer commands |
| `config.example.json` | Settings template → copy to `config.json` |
| `install-startup.cmd` | Start it now **and** every time Windows starts (hidden) |
| `stop.cmd` | Stop it |
| `uninstall-startup.cmd` | Stop it and remove it from Windows start |
| `start-hidden.vbs` | Starts it without a window (used by the startup entry) |
| `fake-printer.mjs` | A pretend printer for testing without the real one |
| `agent.log` | Log of what was printed and any problems (created when it runs) |

## Install on the manager PC

1. **Node.js:** open `cmd` and type `node -v`. If you get an error, install the **LTS** version
   from <https://nodejs.org>.
2. **Copy this folder** to the PC, e.g. `C:\POS\print-agent`.
3. In the POS (admin login): **Settings → Kitchen → Set up the kitchen printer**
   - enter the **printer IP** (e.g. `192.168.1.50`), paper size and copies → **Save Printer**
   - click **Create print key** → **Copy** (it is shown only once).
4. In the folder, copy `config.example.json` to **`config.json`** and fill in:
   ```json
   {
     "posUrl": "https://your-pos-site.com",
     "printKey": "dkp_...the key you copied...",
     "pollSeconds": 2,
     "mode": "printer",
     "printerIp": "",
     "printerPort": 9100,
     "beep": false
   }
   ```
   - `posUrl`: your live POS link (no `/` at the end).
   - `printerIp`: leave **empty** to use the IP saved in POS Settings (recommended).
   - `beep`: `true` makes the printer beep after each KOT (if the printer supports it).
5. **Test once:** open `cmd` in the folder and run `node agent.mjs`. You should see
   `Restaurant KOT print program started.` Then in POS Settings click **Test Print**:
   the slip prints in the kitchen and the window shows `Printed TEST KOT`. Close the window (Ctrl + C).
6. **Install:** double-click **`install-startup.cmd`**. It now runs hidden and starts by itself
   with Windows. POS Settings → Kitchen shows **🟢 Print program connected**.
7. **Switch printing on:** POS Settings → **Kitchen Mode** → **🖨️ Thermal Printer** (or **Both**).
   Until then the POS is on **📱 Kitchen Tablet** and nothing is printed.

## Everyday

- Keep the manager PC **on** during service (sleep = Never). It can stay locked.
- Problems are written to `agent.log` in this folder.
- To restart it: double-click `stop.cmd`, then `install-startup.cmd`.

## Test without a printer

- **Text files:** set `"mode": "file"` in `config.json` → each KOT is saved in `fake-prints\`.
- **Pretend printer:** run `node fake-printer.mjs` in a second window, set the printer IP in POS
  Settings to this PC (`127.0.0.1` on the same PC), keep `"mode": "printer"`. Each KOT is shown
  in that window as text, exactly as the printer would receive it.
