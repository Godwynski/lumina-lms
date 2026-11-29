# Lumina DFD v2 (Level 0 and Level 1)

Derived fresh from the code and schema on 2026-11-29. 7 entities (Patron, Library Staff, Librarian, Super Admin kept separate), 7 processes, 8 data stores, 69 Level 1 flows. Each flow is drawn from the lowest role allowed to make it (role inheritance).

Rebuild: edit source/model_source.py (flows with code references), regenerate source/model.py, then
`python3 build.py <outdir>`, `python3 matrix.py <outdir>`, and `python3 make_v7.py v6.docx v7.docx L0.png L1.png` for the manuscript.
