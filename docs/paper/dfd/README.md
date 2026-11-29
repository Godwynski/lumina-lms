# DFD sources (Figure 2 and Figure 2.1)

Everything is generated from `source/model.py`, which holds every entity, process, data store and flow, each flow with its code reference.

Rebuild (needs Python 3 with Pillow and openpyxl, Node with Playwright, and Liberation Sans or Arial):

    cd source
    python3 check.py        # balancing and DFD-rule checks, must print ERRORS []
    python3 build.py ..     # SVG, PNG and .drawio for both diagrams
    python3 docs.py ..      # balancing matrix (.xlsx/.md) and implementation references

The .drawio files open in draw.io (diagrams.net) for manual edits, but changes made there are not fed back into model.py.

Readability revision: the figure now shows the three staff roles as one entity, Library Personnel (role limits are in the matrix). `source/model_detailed.py` keeps the earlier per-role model (109 flows); docs.py writes it into the matrix as the Detailed flow catalogue. `source/make_v6.py` built manuscript v6 from v5.
