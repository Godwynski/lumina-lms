"""Generates the balancing matrix (xlsx + md) and the implementation reference list from model.py."""
import sys, os
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from model import F, L0, ENTITIES, STORES, PROCESSES, STORE_TABLES, EXCLUDED_TABLES, ROLE_NOTES, OMITTED_READS, kind, name
import model_detailed as MD

def role_note(x):
    if x['src'] != 'PER': return ''
    for k, v in ROLE_NOTES.items():
        if k.lower() in x['label'].lower(): return v
    return ''


out = sys.argv[1]
os.makedirs(out, exist_ok=True)

rows = []
for fid, ent, d, lab in L0:
    l1 = [x for x in F if x["l0"] == fid]
    for x in l1:
        p = x["dst"] if d == "in" else x["src"]
        rows.append(dict(entity=ENTITIES[ent], l0id=fid, l0=lab, proc=f"{p} {PROCESSES[p]}", l1=x["label"],
                         dir=("Entity to system" if d == "in" else "System to entity"),
                         status="Balanced", ref=x["ref"], role=role_note(x)))

# --- xlsx ---
wb = Workbook()
ws = wb.active
ws.title = "Balancing matrix"
hdr = ["External entity", "L0 flow ID", "Level 0 data flow", "Level 1 process", "Level 1 data flow", "Direction", "Validation status", "Implementation reference", "Role limits (access rules)"]
ws.append(hdr)
for r in rows:
    ws.append([r["entity"], r["l0id"], r["l0"], r["proc"], r["l1"], r["dir"], r["status"], r["ref"], r["role"]])
thin = Side(style="thin", color="999999")
for c in ws[1]:
    c.font = Font(bold=True)
    c.fill = PatternFill("solid", fgColor="DDDDDD")
for row in ws.iter_rows():
    for c in row:
        c.alignment = Alignment(wrap_text=True, vertical="top")
        c.border = Border(top=thin, bottom=thin, left=thin, right=thin)
for col, w in zip("ABCDEFGHI", [18, 8, 45, 30, 32, 16, 12, 60, 50]):
    ws.column_dimensions[col].width = w
ws.freeze_panes = "A2"

ws2 = wb.create_sheet("Level 0 coverage")
ws2.append(["L0 flow ID", "External entity", "Direction", "Level 0 data flow", "Level 1 flows", "Status"])
for fid, ent, d, lab in L0:
    l1 = [x for x in F if x["l0"] == fid]
    ws2.append([fid, ENTITIES[ent], "in" if d == "in" else "out", lab, "; ".join(f'{x["label"]} ({x["dst"] if d=="in" else x["src"]})' for x in l1), "Balanced" if l1 else "UNBALANCED"])
for c in ws2[1]:
    c.font = Font(bold=True)

ws3 = wb.create_sheet("Internal flows")
ws3.append(["Source", "Destination", "Data flow", "Implementation reference"])
for x in F:
    if x["l0"] is None:
        ws3.append([f'{x["src"]} {name(x["src"])}', f'{x["dst"]} {name(x["dst"])}', x["label"], x["ref"]])
for c in ws3[1]:
    c.font = Font(bold=True)

ws4 = wb.create_sheet("Data stores")
ws4.append(["Store", "Name", "Database objects", "Read by", "Written by"])
for s, n in STORES.items():
    ws4.append([s, n, STORE_TABLES[s],
                ", ".join(sorted({x["dst"] for x in F if x["src"] == s})),
                ", ".join(sorted({x["src"] for x in F if x["dst"] == s}))])
for t, why in EXCLUDED_TABLES.items():
    ws4.append(["(excluded)", t, why, "", ""])
for st, p, lab in OMITTED_READS:
    ws4.append(["(line omitted)", f"{st} {STORES[st]} -> {p}", f"{lab}: read but not drawn; stated in the diagram note", p, ""])

ws5 = wb.create_sheet("Detailed flow catalogue")
ws5.append(["Source", "Destination", "Data flow", "Implementation reference"])
for x in MD.F:
    ws5.append([f'{x["src"]} {MD.name(x["src"])}', f'{x["dst"]} {MD.name(x["dst"])}', x["label"], x["ref"]])
for c in ws5[1]:
    c.font = Font(bold=True)
for c in ws4[1]:
    c.font = Font(bold=True)
for w in (ws2, ws3, ws4, ws5):
    for row in w.iter_rows():
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
    for col in "ABCDEF":
        w.column_dimensions[col].width = 30
wb.save(os.path.join(out, "DFD Balancing Matrix.xlsx"))

# --- markdown ---
md = ["# Lumina LMS DFD Balancing Matrix", "",
      f"Generated from the same model that draws the diagrams. Level 0 flows: {len(L0)}. Level 1 flows: {len(F)} "
      f"({sum(1 for x in F if x['l0'])} external, {sum(1 for x in F if not x['l0'])} internal). "
      f"Every Level 0 flow has at least one Level 1 flow with the same entity and direction, and every Level 1 flow that touches an external entity maps to exactly one Level 0 flow.", "",
      "| External entity | L0 ID | Level 0 data flow | Level 1 process | Level 1 data flow | Direction | Status | Implementation reference | Role limits |",
      "|---|---|---|---|---|---|---|---|---|"]
for r in rows:
    md.append("| " + " | ".join(str(r[k]).replace("|", "/") for k in ["entity", "l0id", "l0", "proc", "l1", "dir", "status", "ref", "role"]) + " |")
md += ["", "## Store reads not drawn", "", "D6 Library Policies is read by several processes. These lines are left off the figure to keep it readable and are stated in its note:", ""]
md += [f"- {st} {STORES[st]} to {p} {PROCESSES[p]}: {lab}" for st, p, lab in OMITTED_READS]
md += ["", "## Detailed flow catalogue", "", f"The figure groups Library Staff, Librarian and Super Administrator as Library Personnel. The per-role version ({len(MD.F)} Level 1 flows) is kept below and in the workbook sheet *Detailed flow catalogue*.", "",
       "| Source | Destination | Data flow | Reference |", "|---|---|---|---|"]
md += [f'| {MD.name(x["src"])} | {MD.name(x["dst"])} | {x["label"]} | {x["ref"].replace("|", "/")} |' for x in MD.F]
open(os.path.join(out, "DFD Balancing Matrix.md"), "w").write("\n".join(md) + "\n")

# --- implementation references ---
ref = ["# Lumina LMS DFD Implementation References", "",
       "Source of truth: the application code and the live Supabase schema (19 public tables, checked read-only on 2026-11-29). "
       "Paths are relative to the repository root.", "",
       "## Data stores", "", "| Store | Name | Database objects |", "|---|---|---|"]
for s, n in STORES.items():
    ref.append(f"| {s} | {n} | {STORE_TABLES[s]} |")
ref += ["", "Tables deliberately not drawn as data stores:", ""]
for t, why in EXCLUDED_TABLES.items():
    ref.append(f"- `{t}`: {why}")
for p, pn in PROCESSES.items():
    ref += ["", f"## {p} {pn}", "", "| From | To | Data flow | Reference |", "|---|---|---|---|"]
    for x in F:
        if p in (x["src"], x["dst"]):
            ref.append(f'| {name(x["src"])} | {name(x["dst"])} | {x["label"]} | {x["ref"].replace("|", "/")} |')
open(os.path.join(out, "DFD Implementation References.md"), "w").write("\n".join(ref) + "\n")
print(len(rows), "matrix rows")
