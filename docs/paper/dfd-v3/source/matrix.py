"""Balancing check and matrix (Markdown + Excel) for the Lumina DFD v2."""
import sys, os
from model import F, L0, L0_PARTS, ENTITIES, STORES, PROCESSES, STORE_TABLES
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment
out = sys.argv[1]
nm = lambda c: ENTITIES.get(c) or (f"{c} {STORES[c]}" if c in STORES else f"{c} {PROCESSES[c]}")
# ---- checks
errs = []
ent_flows = [f for f in F if f["l0"]]
covered = [i for v in L0_PARTS.values() for i in v]
if sorted(covered) != sorted(f["id"] for f in ent_flows): errs.append("Level 0 parts do not match Level 1 entity flows")
for p in PROCESSES:
    if not any(f["dst"] == p for f in F): errs.append(f"{p} has no input")
    if not any(f["src"] == p for f in F): errs.append(f"{p} has no output")
for s in STORES:
    if not any(f["dst"] == s for f in F): errs.append(f"{s} never written")
    if not any(f["src"] == s for f in F): errs.append(f"{s} never read")
for f in F:
    a, b = f["src"], f["dst"]
    if (a in ENTITIES or a in STORES) and (b in ENTITIES or b in STORES): errs.append(f"{f['id']} skips a process")
print("checks:", "OK" if not errs else errs)
# ---- markdown
L = ["# Lumina DFD Balancing Matrix (v3)", "",
     f"Level 0: 1 process, {len(ENTITIES)} external entities, {len(L0)} composite flows. Level 1: {len(PROCESSES)} processes, {len(STORES)} data stores, {len(F)} flows ({len(ent_flows)} to or from entities). Checks: {'all passed' if not errs else '; '.join(errs)}.", "",
     "Higher roles inherit lower-role flows (Super Admin > Librarian > Library Staff, lib/auth/permissions.ts ROLE_RANKS), so each flow is drawn from the lowest role allowed to make it.", "",
     "## 1. Level 0 to Level 1 balancing", "", "| Level 0 flow | Entity | Direction | Level 1 flows (process) |", "| --- | --- | --- | --- |"]
byid = {f["id"]: f for f in F}
for fid, e, d, lab in L0:
    parts = "; ".join(f'{i} {byid[i]["label"]} ({byid[i]["dst"] if d == "in" else byid[i]["src"]})' for i in L0_PARTS[fid])
    L.append(f"| {lab} | {ENTITIES[e]} | {'into system' if d == 'in' else 'out of system'} | {parts} |")
L += ["", "## 2. Level 1 flow catalogue", "", "| ID | From | To | Data flow | Code reference |", "| --- | --- | --- | --- | --- |"]
for f in F: L.append(f"| {f['id']} | {nm(f['src'])} | {nm(f['dst'])} | {f['label']} | {f['ref']} |")
L += ["", "## 3. Data stores", "", "| Store | Tables | Written by | Read by |", "| --- | --- | --- | --- |"]
for s in STORES:
    w = ", ".join(sorted({f['src'] for f in F if f['dst'] == s})); r = ", ".join(sorted({f['dst'] for f in F if f['src'] == s}))
    L.append(f"| {s} {STORES[s]} | {STORE_TABLES[s]} | {w} | {r} |")
L += ["", "## 4. Process input and output summary", "", "| Process | Inputs | Outputs |", "| --- | --- | --- |"]
for p in PROCESSES:
    L.append(f"| {p} {PROCESSES[p]} | {len([f for f in F if f['dst'] == p])} | {len([f for f in F if f['src'] == p])} |")
L += ["", "Not drawn: demo login and demo_accounts (temporary, development only). The daily scheduled job (Vercel Cron) is a time trigger, not an external entity; it starts reservation expiry in 3.0, overdue and due-soon reminders in 6.0, and auto time-out in 5.0."]
open(os.path.join(out, "DFD Balancing Matrix.md"), "w", encoding="utf8").write("\n".join(L) + "\n")
# ---- excel
wb = Workbook(); ws = wb.active; ws.title = "Level 0 balancing"
ws.append(["Level 0 flow", "Entity", "Direction", "Level 1 flows"])
for fid, e, d, lab in L0:
    ws.append([lab, ENTITIES[e], "into system" if d == "in" else "out of system", "; ".join(f'{i} {byid[i]["label"]}' for i in L0_PARTS[fid])])
ws2 = wb.create_sheet("Level 1 flows"); ws2.append(["ID", "From", "To", "Data flow", "Code reference"])
for f in F: ws2.append([f["id"], nm(f["src"]), nm(f["dst"]), f["label"], f["ref"]])
ws3 = wb.create_sheet("Data stores"); ws3.append(["Store", "Tables", "Written by", "Read by"])
for s in STORES:
    ws3.append([f"{s} {STORES[s]}", STORE_TABLES[s], ", ".join(sorted({f['src'] for f in F if f['dst'] == s})), ", ".join(sorted({f['dst'] for f in F if f['src'] == s}))])
for w in wb.worksheets:
    for c in w[1]: c.font = Font(bold=True)
    for col, wd in zip("ABCDE", (34, 26, 26, 50, 60)): w.column_dimensions[col].width = wd
    for row in w.iter_rows():
        for c in row: c.alignment = Alignment(wrap_text=True, vertical="top")
wb.save(os.path.join(out, "DFD Balancing Matrix.xlsx"))
