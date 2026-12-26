#!/usr/bin/env python3
"""Write the synthetic workbooks in fixtures/synthetic/xlsx/ with programs other than this app.

Needs openpyxl; formulas.xlsx also needs LibreOffice (it saves the calculated numbers next to the formulas).
All numbers are calculated from formulas; nothing is measured. Not used by the app or by CI.
"""
import datetime as dt
import math
import subprocess
import tempfile
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import LineChart, Reference

OUT = Path(__file__).resolve().parent.parent / "fixtures/synthetic/xlsx"


def put(ws, rows):
    for r in rows:
        ws.append(r)


def techniques():
    """One sheet for each kind of data, with headers as people write them."""
    wb = Workbook()
    ws = wb.active
    ws.title = "EIS 25C"
    f = [10 ** (5 - k / 2) for k in range(11)]
    put(ws, [["Synthetic membrane, two cycles"], [], ["freq/Hz", "Re(Z)/Ohm", "-Im(Z)/Ohm", "cycle number", None, "remark"]])
    ws.merge_cells("A1:D1")
    for cyc, r in ((1, 40.0), (2, 32.0)):
        for v in f:
            ws.append([v, r, 1 / (2 * math.pi * v * 1e-4), cyc, None, "start" if v == f[0] and cyc == 1 else None])
    ws.append(["overload", 40.0, 3.0, 2])
    ws = wb.create_sheet("CV 50 mVs-1")
    e = [k / 100 for k in range(0, 51)] + [k / 100 for k in range(49, -1, -1)]
    put(ws, [["Potential", "Current density"], ["V", "mA/cm²"]] + [[v, (2.0 if i <= 50 else -2.0) + v] for i, v in enumerate(e)])
    ws = wb.create_sheet("GCD")
    put(ws, [["Time (min)", "Voltage (mV)", "Current (mA)", "Cycle number"]] + [[k / 60, (k if k <= 100 else 200 - k) * 10, 5 if k <= 100 else -5, 1] for k in range(201)])
    ws = wb.create_sheet("Polarization")
    put(ws, [["Current (A)", "Cell voltage (V)"]] + [[k / 10, 1.4 - 0.05 * k / 10] for k in range(1, 21)])
    ws = wb.create_sheet("OCV")
    put(ws, [["SOC (%)", "Voltage (V)"]] + [[s, 1.4 + 0.0257 * math.log(s / (100 - s))] for s in range(10, 100, 10)])
    ws = wb.create_sheet("Stability")
    put(ws, [["Time (h)", "Potential (V)", None, "Time (h)", "Current (mA)"]] + [[k, -0.3 - k * 1e-4, None, k if k < 12 else None, -10 + k * 0.01 if k < 12 else None] for k in range(24)])
    ws = wb.create_sheet("Piezo")
    put(ws, [["Time (s)", "Voltage (mV)", "Pressure (kPa)"]] + [[k / 10, 0 if k < 10 else 3 * math.exp(-(k - 10) / 50), 0 if k < 10 else 20] for k in range(200)])
    ws = wb.create_sheet("Creep")
    put(ws, [["Time (s)", "Displacement (µm)", "Force (N)"]] + [[k, 100 * (1 - math.exp(-k / 20)), 2] for k in range(100)])
    ws = wb.create_sheet("old run")
    ws.sheet_state = "hidden"
    put(ws, [["Potential (V)", "Current (A)"], [0, 1], [1, 2]])
    wb.create_sheet("empty")
    ch = LineChart()
    ch.add_data(Reference(wb["GCD"], min_col=2, min_row=1, max_row=50), titles_from_data=True)
    wb.create_chartsheet("Figure").add_chart(ch)
    wb.save(OUT / "techniques_openpyxl.xlsx")


def formulas():
    """Cells that are more than a number: formulas, percent, dates, errors, TRUE, numbers typed as text."""
    wb = Workbook()
    ws = wb.active
    ws.title = "calculated"
    put(ws, [["Potential (V)", "Current (A)", "Current density (A/cm²)", "SOC (%)", "Date", "Clock"]])
    for k in range(2, 12):
        ws.append([k / 10, k / 100, f"=B{k}/2", k / 20, dt.datetime(2026, 1, k, 10, 30), dt.time(1, k, 5)])
        ws.cell(k, 4).number_format = "0%"
    ws["B5"] = "=1/0"
    ws["B6"] = True
    ws["B7"] = "0,07"
    ws.row_dimensions[8].hidden = True
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "formulas.xlsx"
        wb.save(src)
        subprocess.run(["soffice", "--headless", f"-env:UserInstallation=file://{d}/profile", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", f"{d}/out", str(src)], check=True, stdout=subprocess.DEVNULL)
        (OUT / "formulas_libreoffice.xlsx").write_bytes((Path(d) / "out/formulas.xlsx").read_bytes())
    wb.save(OUT / "formulas_not_calculated_openpyxl.xlsx")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    techniques()
    formulas()
