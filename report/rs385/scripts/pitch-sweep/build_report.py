"""Build the RS-385 pitch sweep characterization report, revision C (Word, French).

Inputs:  data/pitch-sweep/derived/*.json (analyze.py), images/pitch-sweep/ (widget captures
         and rev-b figures from figures.py), graphs/rs385-pitch-sweep.spikypanda.
Outputs: rs385-pitch-sweep.fr.docx, pitch-sweep.report.json (structured model),
         pitch-sweep.manifest.json (artifacts with SHA-256).

Run from report/rs385:  python -I scripts/pitch-sweep/build_report.py
Every number in the text is read from the derived datasets, none is typed by hand.
Structure: industrial-scientific-report skill v1.0.0 (sections 0 to 17).
"""
import hashlib
import json
import math
import platform
from datetime import date
from pathlib import Path

import matplotlib
import numpy as np
from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[2]
DERIVED = ROOT / "data" / "pitch-sweep" / "derived"
RAW = ROOT / "data" / "pitch-sweep" / "raw"
IMG = ROOT / "images" / "pitch-sweep"
OUT_DOCX = ROOT / "rs385-pitch-sweep.fr.docx"
OUT_MODEL = ROOT / "pitch-sweep.report.json"
OUT_MANIFEST = ROOT / "pitch-sweep.manifest.json"

REF = "DV-CR-RS385-PS-001"
REV = "C"
STATUS = "DRAFT (brouillon)"
STATUS_SHORT = "DRAFT"
ORG = "DotVision, Engineering & Research"
TODAY = date(2026, 12, 10)

# DotVision identity: logo (near-black 0C1214, cyan 21B2E7) and the palette of
# the 2026 investor deck (navy 0B2138, blue 0E7CAE, slate 5C6E7C, ice EFF5F9).
C_H1, C_H2, C_TEXT, C_MUTED = "0B2138", "0E7CAE", "16232E", "5C6E7C"
C_ACCENT, C_ACCENT_DARK = "21B2E7", "0E7CAE"
C_TABLE, C_BORDER, C_BORDER_DARK = "EFF5F9", "C6D7E4", "93A3AF"
C_WARN, C_OK = "B06A16", "1B7F4F"
G = 9.81


# ── Numbers ─────────────────────────────────────────────────────────────

def fr(x: float, nd: int = 2) -> str:
    """French decimal notation with a real minus sign."""
    if x is None:
        return "n.d."
    s = f"{x:,.{nd}f}".replace(",", " ").replace(".", ",")
    return s.replace("-", "−")


def sci(x: float, nd: int = 1) -> str:
    m, e = f"{x:.{nd}e}".split("e")
    return f"{fr(float(m), nd)} × 10^{int(e)}".replace("^-", "^−")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


ind = json.loads((DERIVED / "indicators-rev-b.json").read_text(encoding="utf-8"))
rows = ind["rows"]
chk_doc = json.loads((DERIVED / "checks-rev-b.json").read_text(encoding="utf-8"))
chk, integ = chk_doc["checks"], chk_doc["integrity"]
integ_c = json.loads((DERIVED / "integration-rev-c.json").read_text(encoding="utf-8"))
rev_a = json.loads((DERIVED / "indicators-rev-a.json").read_text(encoding="utf-8"))
graph = json.loads((ROOT / "graphs" / "rs385-pitch-sweep.spikypanda").read_text(encoding="utf-8"))
nodes = {n["id"]: n for n in graph["model"]["nodes"]}
P = [r["pitch_deg"] for r in rows]
R0, R90 = rows[0], rows[-1]
by = {r["pitch_deg"]: r for r in rows}

i1_0 = R0["current_1x"]
cos_anch = chk["current_1x_vs_cos_anchored"]
cos_fit = chk["current_1x_vs_cos_fitted"]
res_max_mA = max(abs(v) for v in cos_anch["residual_A"][:-1]) * 1e3
res_max_pitch = P[int(np.argmax([abs(v) for v in cos_anch["residual_A"][:-1]]))]
U_all = [r["current_1x_U_k2"] for r in rows]
fz_dec = chk["forceZ_mean_decomposition"]
fz_unexp = [v for v in fz_dec["unexplained_over_cos_N"] if v is not None]
imu = chk["imu_dc_vs_gravity"]
acc = chk["accel_1x_vs_omega"]
i2_ratio = [r["current_2x"] / (R0["current_2x"] * math.cos(math.radians(r["pitch_deg"])) ** 2) for r in rows[1:-1]]
drift_max = max(abs(r["current_1x_half_drift"]) for r in rows if r["current_1x_half_drift"] is not None)
uA_max = max(r["current_1x_uA"] for r in rows)
uB = R0["current_1x_uB"]
revA0 = rev_a[0]
bias_pct = integ_c["scheme_vs_exact_rel"][0] * 100
fit_pct = integ_c["measured_vs_scheme_max_rel"] * 100
hc = integ_c["housing"]
attitude = nodes["node_3"]["data"]

# ── Document helpers ────────────────────────────────────────────────────

LOGO = ROOT / "images" / "brand" / "dotvision-logo.png"
LOGO_WHITE = ROOT / "images" / "brand" / "dotvision-logo-white.png"
FONT, FONT_HEAD, FONT_MONO = "Calibri", "Calibri Light", "Consolas"

doc = Document()
st = doc.styles


def set_fonts(style_or_run_rpr, name):
    fonts = style_or_run_rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        style_or_run_rpr.append(fonts)
    for a in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(a), name)
    for a in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"):
        if fonts.get(qn(a)) is not None:
            del fonts.attrib[qn(a)]


def p_border(p, side, color, size=8, space=4):
    ppr = p._p.get_or_add_pPr() if hasattr(p, "_p") else p
    bdr = ppr.find(qn("w:pBdr"))
    if bdr is None:
        bdr = OxmlElement("w:pBdr")
        ppr.append(bdr)
    e = OxmlElement(f"w:{side}")
    e.set(qn("w:val"), "single")
    e.set(qn("w:sz"), str(size))
    e.set(qn("w:space"), str(space))
    e.set(qn("w:color"), color)
    bdr.append(e)


def p_shade(p, color):
    ppr = p._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    ppr.append(shd)


normal = st["Normal"]
normal.font.name = FONT
normal.font.size = Pt(10.5)
normal.font.color.rgb = RGBColor.from_string(C_TEXT)
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.15
normal.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
normal.paragraph_format.widow_control = True
set_fonts(normal.element.get_or_add_rPr(), FONT)
for name, size, color, before, after, bold in (
        ("Title", 26, "FFFFFF", 0, 6, False), ("Heading 1", 17, C_H1, 22, 8, False),
        ("Heading 2", 12.5, C_H2, 14, 4, True), ("Heading 3", 10.5, C_H2, 10, 3, True)):
    s = st[name]
    s.font.size = Pt(size)
    s.font.bold = bold
    s.font.italic = False
    s.font.color.rgb = RGBColor.from_string(color)
    s.paragraph_format.space_before = Pt(before)
    s.paragraph_format.space_after = Pt(after)
    s.paragraph_format.keep_with_next = True
    s.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.LEFT
    set_fonts(s.element.get_or_add_rPr(), FONT_HEAD if name in ("Title", "Heading 1") else FONT)
    # Remove the theme underline/border Word puts on Title.
    ppr = s.element.get_or_add_pPr()
    for old in ppr.findall(qn("w:pBdr")):
        ppr.remove(old)
p_border(st["Heading 1"].element.get_or_add_pPr(), "bottom", C_ACCENT, size=12, space=4)
for lst in ("List Bullet",):
    st[lst].paragraph_format.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    st[lst].paragraph_format.space_after = Pt(3)

sec = doc.sections[0]
sec.page_width, sec.page_height = Cm(21), Cm(29.7)
sec.left_margin = sec.right_margin = Cm(2.3)
sec.top_margin, sec.bottom_margin = Cm(2.6), Cm(2.2)
sec.header_distance, sec.footer_distance = Cm(1.1), Cm(1.0)
sec.different_first_page_header_footer = True

fig_no = [0]
tab_no = [0]
eq_no = [0]


def field(run, instr: str):
    for kind, text in (("begin", None), (None, instr), ("separate", None), (None, "1"), ("end", None)):
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
            run._r.append(el)
        elif text == instr:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = f" {instr} "
            run._r.append(el)
        else:
            el = OxmlElement("w:t")
            el.text = text
            run._r.append(el)


def small_run(p, text, color=C_MUTED, size=8, bold=False):
    r = p.add_run(text)
    r.font.size, r.font.color.rgb, r.bold = Pt(size), RGBColor.from_string(color), bold
    return r


def tab_stop_right(p, pos_cm):
    ppr = p._p.get_or_add_pPr()
    tabs = OxmlElement("w:tabs")
    for clear in (4680, 9360):  # the Header and Footer styles' own center and right tabs
        c = OxmlElement("w:tab")
        c.set(qn("w:val"), "clear")
        c.set(qn("w:pos"), str(clear))
        tabs.append(c)
    t = OxmlElement("w:tab")
    t.set(qn("w:val"), "right")
    t.set(qn("w:pos"), str(int(pos_cm * 567)))
    tabs.append(t)
    ppr.append(tabs)


def header_footer(section, landscape=False):
    width = (29.7 if landscape else 21) - 4.6
    section.header.is_linked_to_previous = False
    section.footer.is_linked_to_previous = False
    hp = section.header.paragraphs[0]
    hp.text = ""
    hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    tab_stop_right(hp, width)
    hp.add_run().add_picture(str(LOGO), height=Cm(0.75))
    small_run(hp, "\t")
    small_run(hp, "RAPPORT DE CARACTÉRISATION  ·  ", C_H1, 7.5, True)
    small_run(hp, REF, C_ACCENT_DARK, 7.5, True)
    p_border(hp, "bottom", C_BORDER, size=6, space=6)
    fp = section.footer.paragraphs[0]
    fp.text = ""
    fp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    tab_stop_right(fp, width)
    p_border(fp, "top", C_BORDER, size=6, space=6)
    small_run(fp, f"{ORG}  ·  {REF}  ·  Rév. {REV}  ·  Confidentialité : non fournie  ·  {STATUS_SHORT}", C_MUTED, 7.5)
    small_run(fp, "\t")
    r = small_run(fp, "", C_H1, 8, True)
    field(r, "PAGE")
    small_run(fp, " / ", C_MUTED, 8)
    r = small_run(fp, "", C_MUTED, 8)
    field(r, "NUMPAGES")


header_footer(sec)


def para(text: str = "", *, bold_lead: str | None = None, style: str | None = None, size=None, color=None, italic=False, align=None, mono=False, box=False):
    p = doc.add_paragraph(style=style)
    if bold_lead:
        r = p.add_run(bold_lead)
        r.bold = True
        r.font.color.rgb = RGBColor.from_string(C_H2)
    r = p.add_run(text)
    r.italic = italic
    if size:
        r.font.size = Pt(size)
    if color:
        r.font.color.rgb = RGBColor.from_string(color)
    if mono:
        r.font.name = FONT_MONO
        set_fonts(r._r.get_or_add_rPr(), FONT_MONO)
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p_shade(p, C_TABLE)
        p.paragraph_format.left_indent = Cm(0.3)
        p.paragraph_format.space_after = Pt(2)
    if align is not None:
        p.alignment = align
    if box:
        boxed(p)
    return p


def boxed(p, color=None):
    p_shade(p, C_TABLE)
    p_border(p, "left", color or C_ACCENT, size=24, space=8)
    p.paragraph_format.left_indent = Cm(0.35)
    p.paragraph_format.right_indent = Cm(0.2)


def bullets(items, box=False):
    for it in items:
        p = doc.add_paragraph(style="List Bullet")
        if isinstance(it, tuple):
            r = p.add_run(it[0])
            r.bold = True
            r.font.color.rgb = RGBColor.from_string(C_H1)
            p.add_run(it[1])
        else:
            p.add_run(it)
        if box:
            boxed(p)


def h1(t):
    num, _, rest = t.partition(". ")
    p = doc.add_heading(level=1)
    if rest:
        r = p.add_run(num + "  ")
        r.font.color.rgb = RGBColor.from_string(C_ACCENT)
        p.add_run(rest)
    else:
        p.add_run(t)


def h2(t):
    doc.add_heading(t, level=2)


def shade(cell, color):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    tcpr.append(shd)


def cell_margins(table, top=50, bottom=50, left=90, right=90):
    tblpr = table._tbl.tblPr
    mar = OxmlElement("w:tblCellMar")
    for side, v in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:w"), str(v))
        e.set(qn("w:type"), "dxa")
        mar.append(e)
    tblpr.append(mar)


def borders(table, inside_v=False):
    tblpr = table._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{edge}")
        if edge in ("left", "right") or (edge == "insideV" and not inside_v):
            e.set(qn("w:val"), "nil")
        else:
            e.set(qn("w:val"), "single")
            e.set(qn("w:sz"), "12" if edge == "bottom" else "4")
            e.set(qn("w:color"), C_H1 if edge == "bottom" else C_BORDER)
        b.append(e)
    tblpr.append(b)


def caption(kind: str, n: int, text: str):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    r = p.add_run(f"{kind} {n}  ")
    r.bold, r.font.size, r.font.color.rgb = True, Pt(8.5), RGBColor.from_string(C_ACCENT_DARK)
    r2 = p.add_run(text)
    r2.font.size, r2.italic, r2.font.color.rgb = Pt(8.5), True, RGBColor.from_string(C_MUTED)
    p.paragraph_format.space_after = Pt(4)
    return p


def table(header, body, *, widths=None, size=8.5, caption=None, mono_cols=(), first_col_bold=False):
    if caption:
        tab_no[0] += 1
        p = doc.add_paragraph()
        r = p.add_run(f"Tableau {tab_no[0]}  ")
        r.bold, r.font.size, r.font.color.rgb = True, Pt(8.5), RGBColor.from_string(C_ACCENT_DARK)
        r2 = p.add_run(caption)
        r2.font.size, r2.italic, r2.font.color.rgb = Pt(8.5), True, RGBColor.from_string(C_MUTED)
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_after = Pt(3)
    t = doc.add_table(rows=1, cols=len(header))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t)
    cell_margins(t)
    for i, h in enumerate(header):
        c = t.rows[0].cells[i]
        c.text = ""
        pp = c.paragraphs[0]
        pp.alignment = WD_ALIGN_PARAGRAPH.LEFT
        r = pp.add_run(h)
        r.bold, r.font.size = True, Pt(size)
        r.font.color.rgb = RGBColor.from_string("FFFFFF")
        shade(c, C_H1)
    trpr = t.rows[0]._tr.get_or_add_trPr()
    th = OxmlElement("w:tblHeader")
    th.set(qn("w:val"), "true")
    trpr.append(th)
    for k, row in enumerate(body):
        cells = t.add_row().cells
        for i, v in enumerate(row):
            cells[i].text = ""
            pp = cells[i].paragraphs[0]
            pp.alignment = WD_ALIGN_PARAGRAPH.LEFT
            pp.paragraph_format.space_after = Pt(0)
            r = pp.add_run(str(v))
            r.font.size = Pt(size)
            if i in mono_cols:
                r.font.name = FONT_MONO
                set_fonts(r._r.get_or_add_rPr(), FONT_MONO)
                r.font.size = Pt(size - 0.5)
            if first_col_bold and i == 0:
                r.bold = True
                r.font.color.rgb = RGBColor.from_string(C_H1)
            if k % 2 == 1:
                shade(cells[i], C_TABLE)
    keep = len(t.rows) <= 22
    for k, row in enumerate(t.rows):
        trpr = row._tr.get_or_add_trPr()
        cs = OxmlElement("w:cantSplit")
        cs.set(qn("w:val"), "true")
        trpr.append(cs)
        for c in row.cells:
            c.paragraphs[0].paragraph_format.space_after = Pt(0)
            c.paragraphs[0].paragraph_format.line_spacing = 1.0
            c.paragraphs[0].paragraph_format.keep_with_next = keep and k < len(t.rows) - 1
    if widths:
        for row in t.rows:
            for i, w in enumerate(widths):
                row.cells[i].width = Cm(w)
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(4)
    spacer.paragraph_format.line_spacing = 0.8
    return t


def figure(path: Path, caption_text: str, width_cm: float = 16.0):
    fig_no[0] += 1
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.space_before = Pt(6)
    p.add_run().add_picture(str(path), width=Cm(width_cm))
    caption("Figure", fig_no[0], caption_text)
    return fig_no[0]


def equation(text: str):
    eq_no[0] += 1
    t = doc.add_table(rows=1, cols=2)
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    a, b = t.rows[0].cells
    a.width, b.width = Cm(14.4), Cm(2)
    ra = a.paragraphs[0].add_run(text)
    ra.italic, ra.font.size = True, Pt(11)
    set_fonts(ra._r.get_or_add_rPr(), "Cambria Math")
    a.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
    rb = b.paragraphs[0].add_run(f"({eq_no[0]})")
    rb.font.color.rgb = RGBColor.from_string(C_MUTED)
    b.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT
    return eq_no[0]


def analysis_block(title, obs, interp, evidence, limits, reco):
    h2(title)
    for lead, text, color in (("Observation. ", obs, C_ACCENT), ("Interprétation. ", interp, C_H2), ("Preuves. ", evidence, C_BORDER_DARK),
                              ("Limites. ", limits, C_WARN), ("Recommandation. ", reco, C_OK)):
        p = para(text, bold_lead=lead)
        p_border(p, "left", color, size=18, space=8)
        p.paragraph_format.left_indent = Cm(0.35)
        p.paragraph_format.space_after = Pt(4)


def kpis(items):
    """A row of key figures: value, label, note."""
    t = doc.add_table(rows=1, cols=len(items))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell_margins(t, top=120, bottom=120, left=120, right=120)
    tblpr = t._tbl.tblPr
    b = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH"):
        e = OxmlElement(f"w:{edge}")
        e.set(qn("w:val"), "nil")
        b.append(e)
    e = OxmlElement("w:insideV")
    e.set(qn("w:val"), "single")
    e.set(qn("w:sz"), "18")
    e.set(qn("w:color"), "FFFFFF")
    b.append(e)
    tblpr.append(b)
    for c, (value, label, note) in zip(t.rows[0].cells, items):
        shade(c, C_TABLE)
        c.width = Cm(16.4 / len(items))
        p = c.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p_border(p, "top", C_ACCENT, size=24, space=6)
        r = p.add_run(value)
        r.font.size, r.font.color.rgb = Pt(17), RGBColor.from_string(C_H1)
        set_fonts(r._r.get_or_add_rPr(), FONT_HEAD)
        p.paragraph_format.space_after = Pt(0)
        for text, size, color, bold in ((label, 8.5, C_H2, True), (note, 7.5, C_MUTED, False)):
            q = c.add_paragraph()
            q.alignment = WD_ALIGN_PARAGRAPH.LEFT
            q.paragraph_format.space_after = Pt(0)
            small_run(q, text, color, size, bold)
    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(6)


def page_break():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def new_section(landscape: bool):
    s = doc.add_section()
    if landscape:
        s.orientation = WD_ORIENT.LANDSCAPE
        s.page_width, s.page_height = Cm(29.7), Cm(21)
    else:
        s.orientation = WD_ORIENT.PORTRAIT
        s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.left_margin = s.right_margin = Cm(2.3)
    s.top_margin, s.bottom_margin = Cm(2.6), Cm(2.2)
    s.header_distance, s.footer_distance = Cm(1.1), Cm(1.0)
    s.different_first_page_header_footer = False
    header_footer(s, landscape)
    return s


# ── 0. Cover page ───────────────────────────────────────────────────────

cover = doc.add_table(rows=1, cols=1)
cover.alignment = WD_TABLE_ALIGNMENT.CENTER
cell = cover.rows[0].cells[0]
cell.width = Cm(16.4)
shade(cell, C_H1)
cell_margins(cover, top=500, bottom=500, left=500, right=500)
cp = cell.paragraphs[0]
cp.add_run().add_picture(str(LOGO_WHITE), height=Cm(2.2))
cp.paragraph_format.space_after = Pt(36)
k = cell.add_paragraph()
small_run(k, "RAPPORT DE CARACTÉRISATION  ·  MODÈLE NUMÉRIQUE", C_ACCENT, 9.5, True)
k.paragraph_format.space_after = Pt(8)
tp = cell.add_paragraph(style="Title")
tp.add_run("Moteur RS-385 avec flèche de rotor")
sp = cell.add_paragraph()
r = sp.add_run("Effet de l'inclinaison de l'arbre, de 0 à 90°, sur les signatures de courant et d'accélération")
r.font.size, r.font.color.rgb = Pt(14), RGBColor.from_string("C6D7E4")
set_fonts(r._r.get_or_add_rPr(), FONT_HEAD)
sp.alignment = WD_ALIGN_PARAGRAPH.LEFT
sp.paragraph_format.space_after = Pt(40)
mp = cell.add_paragraph()
small_run(mp, f"{REF}   ·   Révision {REV}   ·   {TODAY.strftime('%d/%m/%Y')}", "FFFFFF", 10, True)
mp.alignment = WD_ALIGN_PARAGRAPH.LEFT
spacer = doc.add_paragraph()
spacer.paragraph_format.space_after = Pt(18)
table(["Champ", "Valeur"], [
    ["Catégorie", "CR, Characterization Report. Objet : modèle numérique simulé ; aucune mesure physique."],
    ["Projet", "SpikyPanda, chaîne RS-385 (moteur DC à balais, turbine, défauts mécaniques)"],
    ["Client", "Non fourni"],
    ["Équipement", "Graphe rs385-pitch-sweep.spikypanda (36 nœuds, 40 liens), SHA-256 " + sha256(ROOT / "graphs" / "rs385-pitch-sweep.spikypanda")[:16] + "…"],
    ["Organisation", ORG],
    ["Confidentialité", "Non fournie ; à fixer par l'autorité d'approbation"],
    ["Statut", f"{STATUS} : non revu, non approuvé"],
], widths=[3.6, 12.8], size=9, first_col_bold=True)

# ── TOC ─────────────────────────────────────────────────────────────────
page_break()
hp_ = doc.add_paragraph()
r = hp_.add_run("Sommaire")
r.font.size, r.font.color.rgb = Pt(17), RGBColor.from_string(C_H1)
set_fonts(r._r.get_or_add_rPr(), FONT_HEAD)
p_border(hp_, "bottom", C_ACCENT, size=12, space=4)
hp_.paragraph_format.space_after = Pt(12)
r = doc.add_paragraph().add_run()
field(r, 'TOC \\o "1-2" \\h \\z \\u')

# ── 1. Document control ─────────────────────────────────────────────────
h1("1. Maîtrise du document")
doc.paragraphs[-1].paragraph_format.page_break_before = True
table(["Rév.", "Date", "Nature", "Traçabilité"], [
    ["A", "09/12/2026", "Première rédaction, structure libre, en français.", "commit b7308a4, fichier rs385-pitch-sweep.fr.docx"],
    ["B", "09/12/2026", "Refonte selon le skill industrial-scientific-report v1.0.0 ; indicateurs recalculés sur les séries brutes (méthode corrigée) ; corrections listées en section 12.", "commit 99feb21"],
    ["C", "10/12/2026", "Solveur et schémas d'intégration renseignés (section 5) ; effet du pas de temps sur l'accélération 1x chiffré (sections 10.5 et 12, A10 et A11).", "ce document ; pitch-sweep.manifest.json"],
], widths=[1.2, 2.2, 8.3, 4.8], caption="Historique des révisions.")
table(["Rôle", "Nom"], [
    ["Rédaction", ORG + " (préparation assistée par outil)"],
    ["Vérification technique", "Non désignée"],
    ["Approbation", "Non désignée"],
    ["Diffusion", "Non fournie"],
], widths=[5, 11.5], caption="Rôles.")
para("Documents liés : report/rs385/README.md ; report/rs385/rs385-dc-report.md (chaîne RS-385 complète, 4 décembre 2026) ; "
     "docs/architecture/graph-metadata-panel.md (outils MCP du Studio).")

# ── 2. Executive summary ────────────────────────────────────────────────
h1("2. Synthèse")
para(bold_lead="Objet. ", text=f"Ce rapport caractérise un modèle numérique : un moteur DC RS-385 qui entraîne une turbine de {fr(0.05*1000,0)} g, "
     "avec une flèche de rotor causée par la gravité, un balourd et un accéléromètre trois axes fixé au repère du moteur. "
     "On fait varier l'inclinaison de l'arbre (pitch) de 0° (arbre horizontal) à 90° (arbre vertical) par pas de 15°, et l'on mesure dans la simulation "
     "le courant, la vitesse, les forces radiales et les accélérations. Aucune mesure n'a été faite sur un moteur réel : les résultats décrivent le modèle, pas un RS-385 physique.")
para(bold_lead="Conditions. ", text=f"Tension d'induit {fr(nodes['node_5']['data']['_value'],1)} V, gravité 9,81 m/s², pas de temps 80 µs (12,5 kHz), "
     "0,4 s de stabilisation puis 0,4 s d'enregistrement (5 000 échantillons, environ 48 tours) par angle, une seule exécution par angle.")
kpis([
    (fr(i1_0, 3) + " A", "courant 1x à 0°", "disparaît à 90°"),
    (fr(cos_anch["residual_max_abs_pct_of_I1_0"], 2) + " %", "écart max. à la loi", "I₁ₓ(0°) · cos(pitch)"),
    (fr(-R0["sagZ_um"], 1) + " µm", "flèche à 0°", fr(-R0["sagZ_um"] / 500 * 100, 1) + " % de l'entrefer"),
    (fr(np.mean(fz_unexp), 3) + " N", "force Z non expliquée", "× cos(pitch), anomalie A1"),
])
para(bold_lead="Résultats principaux.", text="")
bullets(box=True, items=[
    ("Courant 1x. ", f"La composante du courant à la fréquence de rotation ({fr(R0['f1_hz'],1)} Hz) vaut {fr(i1_0,4)} A à 0° (U = {fr(R0['current_1x_U_k2']*1e3,1)} mA, k = 2), "
     f"{fr(by[45]['current_1x'],4)} A à 45° et {fr(R90['current_1x']*1e3,2)} mA à 90°, ce qui est le plancher de bruit du capteur simulé. Elle suit I₁ₓ(0°) · cos(pitch) avec un écart maximal de "
     f"{fr(res_max_mA,2)} mA ({fr(cos_anch['residual_max_abs_pct_of_I1_0'],2)} % de I₁ₓ(0°))."),
    ("Flèche. ", f"{fr(-R0['sagZ_um'],2)} µm à 0°, soit {fr(-R0['sagZ_um']/500*100,1)} % de l'entrefer, et zéro à 90°, conforme à la formule du nœud m·g·cos(pitch)/k."),
    ("Accéléromètre, composante continue. ", "La gravité passe de l'axe Z à l'axe X selon g·cos(pitch) et −g·sin(pitch), "
     f"avec des écarts inférieurs à {fr(max(abs(v) for v in imu['aZ_residual'])*1e3,2)} × 10⁻³ m/s²."),
    ("Accéléromètre, composante 1x. ", f"{fr(R0['aY_1x'],3)} à {fr(R90['aY_1x'],3)} m/s² : elle vient du balourd. Sa hausse de {fr((acc['aY_1x_ratio_90_over_0']-1)*100,2)} % "
     f"s'explique par la vitesse, qui augmente avec le pitch, selon (ω/ω₀)⁴ (attendu : {fr((acc['expected_accel_ratio_90_over_0']-1)*100,2)} %). "
     f"Ces amplitudes sont surestimées de {fr(bias_pct,1)} % par le pas de temps (section 10.5)."),
])
para(bold_lead="Anomalies. ", text="La force radiale Z moyenne sur le moteur contient un terme de "
     f"{fr(np.mean(fz_unexp),4)} N · cos(pitch) qui n'est expliqué ni par le poids de la turbine ni par la force magnétique de la flèche (section 12, A1). "
     "Plusieurs valeurs de la révision A étaient faussées par la méthode de calcul et sont corrigées (section 12, A3 à A6).")
para(bold_lead="Acceptation. ", text="Aucun critère d'acceptation n'est défini pour cet essai : sans objet.")
para(bold_lead="Suites proposées. ", text="Identifier l'origine du terme de force non expliqué ; refaire le balayage avec répétitions et graines différentes ; "
     "comparer le modèle à un banc RS-385 réel avant toute conclusion sur un moteur physique (section 15).")

# ── 3. Objectives ───────────────────────────────────────────────────────
h1("3. Objectifs de l'essai")
para(bold_lead="Contexte. ", text="La chaîne RS-385 de SpikyPanda sert à étudier les signatures de défauts dont l'amplitude dépend de la gravité (travaux sur la microgravité, "
     "voir rs385-dc-report.md). Incliner l'arbre réduit la composante de la gravité perpendiculaire à l'arbre sans changer la gravité elle-même, "
     "ce qui permet d'étudier cette dépendance au sol.")
para("Questions et hypothèses :")
table(["Id", "Hypothèse", "Grandeur testée"], [
    ["H1", "La composante 1x du courant due à la flèche est proportionnelle à cos(pitch).", "Courant mesuré par le capteur simulé, composante à f₁"],
    ["H2", "L'accéléromètre fixé au repère du moteur lit la projection de la gravité : −g·sin(pitch) sur X, g·cos(pitch) sur Z, 0 sur Y.", "Composantes continues des trois axes"],
    ["H3", "La composante 1x des accélérations vient du balourd et ne dépend pas du pitch.", "Composantes 1x de accY et accZ"],
    ["H4", "La force radiale Z moyenne est la somme du poids de la turbine et de la force magnétique de la flèche.", "Force Z moyenne du moteur"],
], widths=[1.2, 9.3, 6], caption="Hypothèses de l'essai.")
para("Résultats attendus : une loi en cosinus pour la flèche et le courant 1x, un transfert de la gravité de Z vers X, une composante de balourd constante. "
     "Domaine : pitch de 0 à 90°, yaw et roll nuls, une seule tension d'induit. Hors domaine : pitch négatif ou supérieur à 90°, autres tensions, régimes transitoires.")

# ── 4. Equipment ────────────────────────────────────────────────────────
h1("4. Équipement en essai")
para("L'équipement en essai est un graphe SpikyPanda, enregistré depuis le Studio sous le nom graph (4).json puis versé au dépôt sous "
     "report/rs385/graphs/rs385-pitch-sweep.spikypanda (format .spikypanda version 4). Il n'y a ni fabricant, ni numéro de série : sans objet pour un modèle. "
     "La désignation RS-385 renvoie au moteur DC à balais dont les paramètres ont été repris ; leur provenance n'est pas documentée dans le fichier, "
     "sauf la masse du rotor, indiquée comme lue sur le moteur dans la révision A.")
m, tu, imb, hs = (nodes[k]["data"] for k in ("node_6", "node_7", "node_8", "node_11"))
table(["Nœud", "Paramètre", "Valeur", "Remarque"], [
    ["DC Motor (Dynamic)", "Résistance, inductance d'induit", f"{fr(m['_armatureResistance'],2)} Ω ; {fr(m['_armatureInductance']*1e3,1)} mH", ""],
    ["", "Constantes de couple et de f.c.é.m.", f"{fr(m['_torqueConstant'],5)} N·m/A ; {fr(m['_backEmfConstant'],5)} V·s/rad", ""],
    ["", "Inertie, frottement visqueux", f"{sci(m['_rotorInertia'])} kg·m² ; {sci(m['_viscousFriction'],2)} N·m·s/rad", ""],
    ["", "Masse moteur, masse rotor", f"{fr(m['_motorMass']*1e3,0)} g ; {fr(m['_rotorMass']*1e3,0)} g", "masse rotor : lue sur le moteur (rév. A)"],
    ["", "Entrefer", f"{fr(m['_airGap']*1e3,2)} mm", ""],
    ["", "Raideur radiale du roulement", f"{fr(m['_bearingRadialStiffness'],0)} N/m", "choix de modèle (rév. A), non mesuré"],
    ["", "Raideur de la force magnétique (UMP)", f"{fr(m['_umpRadialStiffness'],0)} N/m", "choix de modèle"],
    ["", "Excentration du centre de masse", f"{fr(m['_comOffset']*1e3,3)} mm", "utilisée par le balourd"],
    ["Turbine Payload", "Masse, rayon de balourd", f"{fr(tu['_payloadMass']*1e3,0)} g ; {fr(tu['_unbalanceRadius']*1e3,0)} mm", ""],
    ["", "Coefficient de ventilateur", f"{sci(tu['_fanCoefficient'])} N·m·s²", "couple de charge k·ω²"],
    ["", "Raideur de roulement, entrefer", f"{sci(tu['_bearingRadialStiffness'],0)} N/m ; {fr(tu['_airGap']*1e3,1)} mm", ""],
    ["Rotor Imbalance", "Sévérité, couplage gravité", f"{fr(imb['_severity'],1)} ; {'activé' if imb['_gravityCoupling'] else 'désactivé'}", ""],
    ["Rotor Eccentricity", "Sévérité", f"{fr(nodes['node_9']['data']['_severity'],0)}", "sans effet"],
    ["Rotor Sag", "(aucun paramètre propre)", "", "flèche = m_rotor · g_radiale / k_roulement"],
    ["Housing Mechanics", "Masse, fréquence propre, amortissement (par axe)", f"{fr(hs['_massY'],1)} kg ; {fr(hs['_naturalFrequencyY'],0)} Hz ; {fr(hs['_dampingRatioY'],2)}", ""],
    ["Number Slider", "Tension d'induit", f"{fr(nodes['node_5']['data']['_value'],1)} V", ""],
], widths=[3.3, 5.2, 4.5, 3.5], size=8, caption="Paramètres du modèle, lus dans le fichier du graphe.")
T_PARAMS = tab_no[0]
para("La flèche agit par deux voies dans le modèle (lecture du code source, packages/dev/plugins/physics/src/electric/motor-dc/dynamic.node.ts). "
     "Sur le courant : l'excentricité de l'entrefer module le flux une fois par tour, selon ε = |e| / entrefer, donc le couple et le courant. "
     "Sur les forces : une force magnétique k_UMP · e, dirigée comme la flèche, donc fixe dans le repère du moteur. La force radiale totale transmise au carter "
     "est cette force plus les forces radiales des défauts (balourd tournant, poids de la turbine).")
equation("e(pitch) = m_rotor · g · cos(pitch) / k_roulement")
equation("I₁ₓ(pitch) ≈ I₁ₓ(0°) · cos(pitch)   (hypothèse H1, linéarité en ε)")
para("où e est la flèche (m), m_rotor la masse du rotor (kg), g = 9,81 m/s², k_roulement la raideur radiale du roulement (N/m), I₁ₓ l'amplitude de la composante du courant à f₁ (A).")

# Fig 1, landscape page.
new_section(landscape=True)
h2("4.1 Chaîne physique du graphe")
n_fig1 = figure(IMG / "fig1-graph-studio.png",
                "Chaîne physique du graphe, exportée du Studio par l'outil MCP graph_export_svg (thème clair, 14 nœuds sur 36, disposition compacte). "
                "De gauche à droite : attitude, défauts, turbine et scène, moteur, carter et capteur de courant, IMU. Les quatre chaînes spectrales "
                "(Buffer, Window, FFT) et les widgets ne sont pas dessinés. Source : images/pitch-sweep/fig1-graph-studio.png.", width_cm=25)
new_section(landscape=False)

# ── 5. Environment ──────────────────────────────────────────────────────
h1("5. Environnement d'essai")
e = nodes["node_2"]["data"]
table(["Élément", "Valeur"], [
    ["Scène (nœud Earth)", f"gravité ({fr(e['_gravity']['x'],0)} ; {fr(e['_gravity']['y'],0)} ; {fr(e['_gravity']['z'],2)}) m/s² ; {fr(e['_temperatureK'],2)} K ; {fr(e['_pressurePa'],0)} Pa ; {fr(e['_densityKgPerM3'],3)} kg/m³"],
    ["Orientation", "nœud Attitude : yaw 0°, roll 0°, pitch imposé ; la matrice (Placement) alimente le moteur, la turbine et le carter ; l'IMU suit le repère du moteur (lien motor.world vers imu.parentWorld)"],
    ["Alimentation", f"tension d'induit constante {fr(nodes['node_5']['data']['_value'],1)} V (Number Slider)"],
    ["Charge mécanique", "couple de ventilateur de la turbine, k·ω²"],
    ["Plateforme d'exécution", "Studio SpikyPanda (node-editor-v2) dans un navigateur, servi par le broker MCP local 1.16.0 sur le port 3000, slot spikypanda-build ; Windows 11 Pro"],
    ["Logiciel", "dépôt spikypanda, état de la branche main au commit e74179f (9 décembre 2026, 15:47) ; modifications non commitées éventuelles non tracées"],
    ["Solveur d'intégration", "Runge-Kutta adaptatif d'ordre 5(4) de Cash-Karp (type « rk4-adaptive »), tolérance 10⁻⁶ ; détail dans le tableau suivant"],
], widths=[4, 12.5], caption="Environnement simulé et plateforme.")
para("Le solveur n'a pas été relevé pendant l'essai. Il est reconstitué à partir du graphe mesuré et du code au commit e74179f : aucun nœud solveur n'est relié à la scène, "
     "le Studio attache donc le solveur par défaut. Ce solveur n'avance que l'état du moteur ; les autres nœuds dynamiques calculent eux-mêmes leur évolution.")
table(["Grandeur", "Nœud", "Schéma d'intégration", "Pas"], [
    ["Courant, vitesse", "DC Motor (Dynamic)", "Cash-Karp 5(4) explicite et adaptatif ; tolérance 10⁻⁶ (relative et absolue) ; tension, couple et flux figés pendant le pas de session", "adaptatif, au plus 80 µs (le pas de session)"],
    ["Angle du rotor", "DC Motor (Dynamic)", "Euler : angle + ω · dt, avec la vitesse en fin de pas", "80 µs"],
    ["Angle de la turbine", "Turbine Payload", "Euler : angle + ω · dt", "80 µs"],
    ["Position, vitesse du carter (3 axes)", "Housing Mechanics", "Euler implicite, d'ordre 1 ; force figée pendant le pas de session", f"{fr(hc['substep_s']*1e6,1)} µs au plus, soit {hc['substeps_per_step']} sous-pas par pas de session"],
], widths=[3.4, 3.3, 6.4, 3.4], size=8, caption="Schémas d'intégration numérique du graphe.")

# ── 6. Instrumentation ──────────────────────────────────────────────────
h1("6. Instrumentation et architecture de mesure")
para("Tous les canaux sont des sorties de nœuds de la simulation, échantillonnées sur l'horloge commune de la session (12,5 kHz, pas de 80 µs). "
     "Il n'y a ni capteur physique, ni étalonnage, ni décalage temporel entre canaux. Deux canaux passent par un modèle de capteur : le courant "
     "(nœud Current Sensor, libellé LEM dans le graphe, mais sans lien avec un produit réel) et les accélérations (nœud IMU). Les autres canaux sont des grandeurs internes du modèle, sans bruit.")
cs, im = nodes["node_14"]["data"], nodes["node_12"]["data"]
table(["Canal", "Grandeur", "Unité", "Source (nœud.propriété)", "Modèle de capteur"], [
    ["C01", "Courant mesuré", "A", "node_14.measuredCurrent", f"bruit σ = {fr(cs['_noiseStdDev'],3)} A ; résolution {fr(cs['_resolution'],3)} A ; bande {fr(cs['_bandwidthHz']/1e3,0)} kHz ; graine {cs['_seed']}"],
    ["C02", "Courant d'induit", "A", "node_6.armatureCurrent", "aucun (grandeur interne)"],
    ["C03 à C05", "Accélérations X, Y, Z", "m/s²", "node_12.measuredAcceleration{X,Y,Z}", f"bruit σ = {fr(im['_noiseStdDev'],3)} m/s² ; mesure la gravité ; graine {im['_seed']} ; repère du moteur"],
    ["C06", "Vitesse angulaire", "rad/s", "node_6.angularVelocity", "aucun"],
    ["C07", "Couple de charge", "N·m", "node_7.loadTorque", "aucun"],
    ["C08, C09", "Forces radiales Y, Z", "N", "node_6.forceY, forceZ", "aucun"],
    ["C10, C11", "Flèche Y, Z", "m", "node_38.eccentricityY, eccentricityZ", "aucun"],
    ["C12", "Couple de gravité du balourd", "N·m", "node_8.gravityTorque", "aucun"],
    ["C13", "Modulation de flux", "sans dimension", "node_6.fluxModulation", "aucun"],
], widths=[1.7, 3.4, 1.6, 4.6, 5.2], size=8, caption="Canaux enregistrés par sweep_run (13 signaux).", mono_cols=(3,))
para("Le graphe contient aussi quatre chaînes spectrales (Buffer de 512 échantillons avec recouvrement de 256, fenêtre de Hann, FFT de 512 points en magnitude) "
     "et dix widgets (six courbes temporelles, quatre spectres). Les widgets ne servent qu'aux figures 2 à 6 ; aucune valeur chiffrée de ce rapport n'est lue sur un widget.")
para("Limites de mesure : résolution fréquentielle des widgets 12 500 / 512 = 24,4 Hz par case ; enregistrement de 0,4 s, soit une résolution de 2,5 Hz pour une analyse "
     "par transformée sur toute la durée (contournée ici par un ajustement à la fréquence mesurée, section 8).")

# ── 7. Protocol ─────────────────────────────────────────────────────────
h1("7. Protocole expérimental")
para("Le protocole exécuté est celui du script scripts/pitch-sweep/acquisition/sweep2.mjs, versé au dépôt sans modification. Aucun protocole écrit n'existait avant l'essai : "
     "le protocole prévu et le protocole exécuté sont donc confondus.")
table(["Étape", "Action (outil MCP du Studio)", "Paramètres"], [
    ["1", "sim_reset", "remise à zéro de la session (courant et vitesse initiaux nuls)"],
    ["2", "pour chaque pitch de 0 à 90° par pas de 15° : sweep_run", "attitude yaw 0, roll 0, pitch ; dt = 80 µs ; settleSteps = 5 000 ; captureSteps = 5 000 ; 13 signaux"],
    ["3", "widget_list puis widget_snapshot après chaque angle", "refus si une tuile fait moins de 400 px de large ; échelle 2"],
    ["4", "sim_reset puis node_set_properties", f"retour à l'attitude enregistrée : yaw {fr(attitude['_yaw'],2)}°, pitch {fr(attitude['_pitch'],1)}°, roll {fr(attitude['_roll'],0)}°"],
], widths=[1.2, 7, 8.3], size=8.5, caption="Séquence exécutée le 9 décembre 2026.")
bullets([
    ("Variable indépendante. ", "pitch : 0, 15, 30, 45, 60, 75, 90°."),
    ("Variables contrôlées. ", "tension, gravité, paramètres du graphe, pas de temps, graines des bruits."),
    ("Conditions initiales. ", "pour 0°, démarrage à l'arrêt pendant la stabilisation ; pour les angles suivants, la session continue sans remise à zéro."),
    ("Critère de stabilisation. ", "aucun critère explicite ; 0,4 s fixe. La stabilité est vérifiée après coup (section 8.3)."),
    ("Répétitions. ", "une exécution par angle ; pas de variation de graine."),
    ("Arrêt et sécurité. ", "sans objet (simulation)."),
])
para("Écart au protocole : aucun écart relevé par rapport au script. Point de vigilance : la continuité de session fait dépendre chaque angle de l'état laissé par le précédent.")

# ── 8. Acquisition and processing ───────────────────────────────────────
h1("8. Acquisition et traitement des données")
h2("8.1 Jeux de données")
ds_rows = []
for p in P:
    src = ind["sources"][str(p)]
    ds_rows.append([f"D{p:02d}", src["file"].replace("data/pitch-sweep/raw/", "raw/"), fr(integ[str(p)]["t_first_s"], 5) + " à " + fr(integ[str(p)]["t_last_s"], 5), src["sha256"][:16] + "…"])
table(["Id", "Fichier (data/pitch-sweep/)", "Temps de session (s)", "SHA-256 (début)"], ds_rows, widths=[1.3, 5, 5, 5.2], size=8,
      caption="Séries brutes, une par angle (JSON, résultat de sweep_run). Empreintes complètes en annexe.", mono_cols=(1, 3))
para("Les séries brutes ne sont pas modifiées. Elles sont conservées dans report/rs385/data/, que le fichier .gitignore du dépôt exclut : elles ne sont donc pas versionnées, "
     "et leur intégrité repose sur les empreintes du manifeste. Les captures de widgets d'origine sont conservées dans data/pitch-sweep/widgets/.")
h2("8.2 Qualité des données")
q = integ["0"]
table(["Contrôle", "Résultat (les 7 séries)"], [
    ["Nombre d'échantillons", ", ".join(str(integ[str(p)]["samples"]) for p in P)],
    ["Pas de temps", f"min {fr(min(integ[str(p)]['dt_min_s'] for p in P)*1e6,4)} µs, max {fr(max(integ[str(p)]['dt_max_s'] for p in P)*1e6,4)} µs"],
    ["Valeurs non finies", str(sum(integ[str(p)]["non_finite"] for p in P))],
    ["Horodatages en double", str(sum(integ[str(p)]["duplicate_timestamps"] for p in P))],
    ["Continuité", "chaque série commence 0,4 s après la fin de la précédente : la stabilisation de 5 000 pas, non enregistrée"],
    ["Quantification du courant", f"toutes les valeurs sont des multiples de {fr(cs['_resolution'],3)} A ({q['current_distinct_levels']} niveaux distincts à 0°)"],
    ["Saturation, écrêtage", "aucune limite de plage n'est modélisée sur les capteurs ; aucun palier anormal relevé"],
], widths=[4.5, 12], size=8.5, caption="Contrôles d'intégrité (data/pitch-sweep/derived/checks-rev-b.json).")
h2("8.3 Traitements")
table(["Id", "Opération", "Entrée", "Sortie", "Paramètres"], [
    ["T-A", "Indicateurs, révision A (scripts/pitch-sweep/acquisition/rev-a-analyze.py)", "D00 à D90", "derived/indicators-rev-a.json", "moyenne sur 5 000 échantillons ; amplitude par DFT à une seule fréquence, signal centré, fenêtre rectangulaire"],
    ["T-B", "Indicateurs, révision B (scripts/pitch-sweep/analyze.py)", "D00 à D90", "derived/indicators-rev-b.json, checks-rev-b.json", "moindres carrés sur [1, cos, sin à f₁, cos, sin à 2f₁] ; 5 blocs de 1 000 échantillons pour l'incertitude de type A"],
    ["T-F", "Figures 7 à 11 (scripts/pitch-sweep/figures.py)", "indicators-rev-b.json", "images/pitch-sweep/rev-b/*.svg, *.png", "200 dpi"],
    ["T-C", "Schémas d'intégration (scripts/pitch-sweep/integration.py)", "indicators-rev-b.json, graphe", "derived/integration-rev-c.json", "réponse exacte du schéma discret du carter à f₁, comparée à la solution continue et aux données"],
], widths=[1.2, 5, 2.4, 3.6, 4.3], size=8, caption="Traitements appliqués.")
para("La fréquence de rotation f₁ est la vitesse moyenne divisée par 2π, pour chaque angle. L'enregistrement couvre "
     f"{fr(R0['rotations_in_capture'],2)} à {fr(R90['rotations_in_capture'],2)} tours, un nombre non entier : la méthode A laisse fuir la composante 1x dans la moyenne et dans l'estimation à 2f₁. "
     "La méthode B estime ensemble la moyenne et les deux composantes, ce qui supprime cette fuite. Les deux méthodes donnent la même composante 1x du courant "
     f"à {fr(max(abs(v) for v in chk['rev_a_vs_rev_b_current_1x']['relative_difference'] if v is not None)*100,2)} % près ; elles diffèrent fortement sur les moyennes et sur la composante 2x (section 12).")
para(f"Stabilité de l'enregistrement : entre la première et la seconde moitié de chaque série, la composante 1x du courant varie au plus de {fr(drift_max*100,2)} %. "
     "La stabilisation de 0,4 s est donc suffisante pour cet indicateur.")
para(f"Logiciels de traitement : Python {platform.python_version()}, NumPy {np.__version__}, Matplotlib {matplotlib.__version__}, python-docx.")

# ── 9. Results ──────────────────────────────────────────────────────────
h1("9. Résultats")
h2("9.1 Indicateurs par angle")
table(["Pitch (°)", "f₁ (Hz)", "ω moy. (rad/s)", "ω crête à crête (rad/s)", "I moy. (A)", "I 1x (A)", "U(I 1x), k = 2 (mA)", "I 2x (mA)", "I crête à crête (A)"],
      [[fr(r["pitch_deg"], 0), fr(r["f1_hz"], 2), fr(r["omega_mean_rad_s"], 1), fr(r["omega_p2p_rad_s"], 1), fr(r["current_mean"], 3), fr(r["current_1x"], 4),
        fr(r["current_1x_U_k2"] * 1e3, 2), fr(r["current_2x"] * 1e3, 2), fr(r["current_p2p_A"], 3)] for r in rows],
      size=8, caption="Grandeurs électriques et vitesse (indicators-rev-b.json).")
T_ELEC = tab_no[0]
table(["Pitch (°)", "Flèche Z (µm)", "Force Z moy. (N)", "Force Y 1x (N)", "accX moy. (m/s²)", "accY moy. (m/s²)", "accZ moy. (m/s²)", "accY 1x (m/s²)", "accZ 1x (m/s²)"],
      [[fr(r["pitch_deg"], 0), fr(r["sagZ_um"], 2), fr(r["forceZ_mean"], 4), fr(r["forceY_1x"], 3), fr(r["aX_mean"], 3), fr(r["aY_mean"], 4), fr(r["aZ_mean"], 3),
        fr(r["aY_1x"], 3), fr(r["aZ_1x"], 3)] for r in rows],
      size=8, caption="Grandeurs mécaniques et accélérations (indicators-rev-b.json).")
T_MECA = tab_no[0]
para(f"Couple de charge moyen : {sci(R0['load_mean'],3)} N·m à 0° et {sci(R90['load_mean'],3)} N·m à 90°. Couple de gravité du balourd, valeur absolue maximale : "
     f"{sci(R0['gravityTorque_abs_max_Nm'],2)} N·m à 0°, nul à 90°. Flèche selon Y : nulle à tous les angles.")

h2("9.2 Widgets du graphe")
para("Les figures 2 à 6 sont des captures des widgets du graphe, faites par l'outil MCP widget_snapshot juste après chaque angle. Leurs réglages sont ceux du graphe : "
     "fenêtre glissante d'environ 0,5 s, axe vertical ajusté à chaque capture, FFT de 512 points avec fenêtre de Hann, magnitude brute, composante continue comprise. "
     "Elles illustrent les signaux ; elles ne servent pas à chiffrer. Les échelles verticales changent d'une capture à l'autre : il faut comparer les valeurs des axes, pas la hauteur des courbes.")
n_f2 = figure(IMG / "widgets-time-pitch-0.png", "Les six widgets temporels à pitch 0° (captures widget_snapshot). Source : images/pitch-sweep/widgets-time-pitch-0.png.", 16)
n_f3 = figure(IMG / "widgets-time-pitch-90.png", "Les six widgets temporels à pitch 90°. Source : images/pitch-sweep/widgets-time-pitch-90.png.", 16)
para(f"À 0°, le courant varie entre {fr(R0['current_min_A'],3)} et {fr(R0['current_max_A'],3)} A et la vitesse entre {fr(R0['omega_min_rad_s'],1)} et {fr(R0['omega_max_rad_s'],1)} rad/s, une fois par tour. "
     f"À 90°, le courant reste entre {fr(R90['current_min_A'],3)} et {fr(R90['current_max_A'],3)} A (bruit et quantification du capteur) et la vitesse est constante à {fr(R90['omega_mean_rad_s'],1)} rad/s. "
     "La gravité passe de accZ à accX ; accY oscille à 1x avec la même amplitude aux deux angles.")
n_f4 = figure(IMG / "widgets-current-by-pitch.png", "Le widget du courant, capturé après chaque angle de 0 à 90°. L'axe du temps suit la session, qui continue d'un angle à l'autre. Source : images/pitch-sweep/widgets-current-by-pitch.png.", 14)
n_f5 = figure(IMG / "widgets-fft-pitch-0.png", "Les quatre widgets FFT à pitch 0° (512 points, Hann, magnitude brute, 0 à 6,25 kHz). Source : images/pitch-sweep/widgets-fft-pitch-0.png.", 16)
n_f6 = figure(IMG / "widgets-fft-pitch-90.png", "Les mêmes widgets FFT à pitch 90°. Source : images/pitch-sweep/widgets-fft-pitch-90.png.", 16)
para("Lecture visuelle des spectres, non quantitative : la raie du courant proche de 121 Hz, visible à 0°, n'apparaît plus à 90° ; le pic de la composante continue "
     "passe de accZ à accX ; la raie à 1x de accY reste présente aux deux angles. À 24,4 Hz par case, la raie à 121 Hz tombe entre deux cases et s'étale sur plusieurs cases.")

h2("9.3 Évolution en fonction du pitch")
n_f7 = figure(IMG / "rev-b" / "fig07-current-1x-vs-pitch.png", "Composante 1x du courant en fonction du pitch, comparée à I₁ₓ(0°) · cos(pitch) ; en bas, l'écart en mA. Barres : incertitude élargie U (k = 2), section 11.", 14.5)
n_f8 = figure(IMG / "rev-b" / "fig08-current-2x-vs-pitch.png", "Composante 2x du courant, comparée à I₂ₓ(0°) · cos²(pitch).", 14.5)
n_f9 = figure(IMG / "rev-b" / "fig09-sag-and-force-vs-pitch.png", "À gauche, la flèche calculée par le nœud Rotor Sag et sa formule. À droite, la force radiale Z moyenne, la somme des deux termes connus et l'écart non expliqué.", 16)
n_f10 = figure(IMG / "rev-b" / "fig10-imu-mean-vs-pitch.png", "Composante continue des trois axes de l'IMU, fixée au repère du moteur ; en tirets, −g·sin(pitch) et g·cos(pitch).", 14.5)
n_f11 = figure(IMG / "rev-b" / "fig11-accel-1x-vs-pitch.png", "Composante 1x des accélérations Y et Z, comparée aux lois en (ω/ω₀)² et en (ω/ω₀)⁴ · H(f)/H(f₀).", 14.5)

# ── 10. Analysis ────────────────────────────────────────────────────────
h1("10. Analyse scientifique et technique")
para("Chaque bloc ci-dessous sépare l'observation (ce que les données établissent), l'interprétation (une explication possible), les preuves, les limites et la recommandation.")
analysis_block(f"10.1 Courant 1x et loi en cosinus (figure {n_f7})",
               f"La composante 1x du courant passe de {fr(i1_0,4)} A à 0° à {fr(R90['current_1x']*1e3,2)} mA à 90°. L'écart à I₁ₓ(0°) · cos(pitch) reste inférieur à {fr(res_max_mA,2)} mA "
               f"(à {res_max_pitch}°), soit {fr(cos_anch['residual_max_abs_pct_of_I1_0'],2)} % de I₁ₓ(0°). Avec un coefficient ajusté (A = {fr(cos_fit['A_A'],4)} A), l'écart maximal tombe à {fr(cos_fit['residual_max_abs_pct_of_A'],2)} %.",
               "La flèche est proportionnelle à cos(pitch) et la modulation de flux est proportionnelle à la flèche ; le courant 1x hérite de cette loi. L'hypothèse H1 est vérifiée dans le modèle.",
               f"Tableau {T_ELEC} ; figure {n_f7} ; formule (1) ; code du nœud DC Motor (modulation ε = |e| / entrefer). La valeur à 90° est du même ordre que l'incertitude élargie ({fr(R90['current_1x_U_k2']*1e3,2)} mA) : c'est le plancher de bruit.",
               f"Plusieurs écarts dépassent l'incertitude élargie (par exemple {fr(cos_anch['residual_A'][1]*1e3,2)} mA à 15°) : ils ne sont donc pas du seul bruit. Une cause possible est la non-linéarité "
               "de la chaîne flux, couple, vitesse, courant, puisque l'ondulation de vitesse change avec le pitch ; elle n'est pas démontrée ici. La loi est établie pour le modèle, pas pour un moteur réel.",
               "Répéter le balayage avec plusieurs graines et une durée plus longue pour séparer le bruit d'un écart systématique.")
analysis_block(f"10.2 Composante 2x du courant (figure {n_f8})",
               f"La composante 2x vaut {fr(R0['current_2x']*1e3,2)} mA à 0° et décroît plus vite que la 1x : son rapport à I₂ₓ(0°) · cos²(pitch) reste entre {fr(min(i2_ratio),2)} et {fr(max(i2_ratio),2)} de 15 à 75°.",
               "Une composante 2x proportionnelle au carré de la flèche serait cohérente avec un terme du second ordre dans la chaîne flux, couple, vitesse.",
               f"Tableau {T_ELEC} ; figure {n_f8}.",
               f"Hypothèse non vérifiée : le modèle de flux du nœud est linéaire en ε, et le terme du second ordre peut venir de la dynamique mécanique. La valeur à 90° ({fr(R90['current_2x']*1e3,2)} mA) est au niveau du bruit.",
               "Si la 2x doit servir d'indicateur, l'étudier sur un balayage de tension et de flèche.")
analysis_block(f"10.3 Flèche et force radiale moyenne (figure {n_f9})",
               f"La flèche suit exactement la formule (1) : écart nul aux arrondis près. La force Z moyenne vaut {fr(R0['forceZ_mean'],4)} N à 0° ; le poids de la turbine ({fr(-fz_dec['payload_weight_N'][0],4)} N) "
               f"et la force magnétique de la flèche ({fr(-fz_dec['ump_from_sag_N'][0],4)} N) n'en expliquent que {fr(-fz_dec['sum_N'][0],4)} N. Il reste {fr(fz_dec['unexplained_N'][0],4)} N, "
               f"soit un terme constant de {fr(np.mean(fz_unexp),4)} N · cos(pitch) (rapport entre {fr(min(fz_unexp),4)} et {fr(max(fz_unexp),4)} N).",
               "Le terme restant varie comme cos(pitch), donc avec la gravité radiale. Il correspond à une masse équivalente de "
               f"{fr(-np.mean(fz_unexp)/G*1e3,2)} g sous 9,81 m/s², ou à une excentricité supplémentaire de {fr(-np.mean(fz_unexp)/4000*1e6,2)} µm vue par la raideur UMP. Son origine n'est pas identifiée.",
               f"Tableau {T_MECA} ; checks-rev-b.json, forceZ_mean_decomposition ; code des nœuds DC Motor, Turbine Payload et Rotor Imbalance (le balourd ne contribue pas à la moyenne).",
               "La comparaison de la flèche à sa formule vérifie l'implémentation du nœud, pas la physique d'un rotor réel. L'hypothèse H4 est rejetée en l'état : il existe une troisième contribution.",
               "Enregistrer séparément chaque contribution à radialForceZ et à l'excentricité agrégée par le moteur.")
analysis_block(f"10.4 Gravité vue par l'IMU (figure {n_f10})",
               f"Les moyennes des trois axes suivent −g·sin(pitch) sur X et g·cos(pitch) sur Z ; les écarts restent sous {fr(max(abs(v) for v in imu['aX_residual'])*1e6,1)} × 10⁻⁶ m/s² sur X et "
               f"{fr(max(abs(v) for v in imu['aZ_residual'])*1e6,1)} × 10⁻⁶ m/s² sur Z. La moyenne de Y reste sous {fr(max(abs(r['aY_mean']) for r in rows)*1e6,0)} × 10⁻⁶ m/s².",
               "Le pitch tourne autour de l'axe Y ; l'IMU, reliée au repère du moteur, lit la projection de la gravité. L'hypothèse H2 est vérifiée.",
               f"Tableau {T_MECA} ; checks-rev-b.json, imu_dc_vs_gravity.",
               "La révision A attribuait un écart de 0,02 à 0,03 m/s² sur Z au carter : c'était un biais de la méthode de calcul (section 12, A3), pas un effet physique.",
               "Aucune.")
analysis_block(f"10.5 Accélération 1x et balourd (figure {n_f11})",
               f"La composante 1x de accY passe de {fr(R0['aY_1x'],3)} à {fr(R90['aY_1x'],3)} m/s² (+{fr((acc['aY_1x_ratio_90_over_0']-1)*100,2)} %), celle de accZ de +{fr((acc['aZ_1x_ratio_90_over_0']-1)*100,2)} %. "
               f"La vitesse moyenne augmente de {fr((R90['omega_mean_rad_s']/R0['omega_mean_rad_s']-1)*100,2)} %, la force 1x de {fr((acc['forceY_1x_ratio_90_over_0']-1)*100,2)} %.",
               "La force de balourd vaut m·r·ω² ; le carter, ressort amorti à 500 Hz, la transforme en déplacement F·H(f)/k ; l'accéléromètre lit ω² fois ce déplacement. L'accélération 1x varie donc comme ω⁴·H(f) : "
               f"+{fr((acc['expected_accel_ratio_90_over_0']-1)*100,2)} % attendu, contre +{fr((acc['aY_1x_ratio_90_over_0']-1)*100,2)} % observé. Le pitch n'agit sur la vibration 1x qu'à travers la vitesse. "
               "L'hypothèse H3 est vérifiée à cette correction près.",
               f"Tableau {T_MECA} ; checks-rev-b.json, accel_1x_vs_omega ; integration-rev-c.json ; paramètres du carter (tableau {T_PARAMS}).",
               f"Le pas de temps fausse l'amplitude : à f₁, le schéma du carter (Euler implicite, force figée pendant 80 µs) donne une accélération {fr(bias_pct,1)} % plus haute que la solution exacte du même carter. "
               f"La réponse calculée de ce schéma reproduit le rapport accélération / force des données à {fr(fit_pct,3)} % près, aux sept angles. Le biais est presque le même à 0° et à 90° ({fr(bias_pct,2)} et {fr(integ_c['scheme_vs_exact_rel'][-1]*100,2)} %), donc la loi en pitch n'en dépend pas. "
               "Le balourd (sévérité 0,2) domine les accélérations 1x : toute autre signature 1x liée à la gravité y est masquée dans ce montage.",
               "Pour étudier une signature vibratoire liée à la gravité, réduire ou couper le balourd.")
analysis_block("10.6 Vitesse et courant moyens",
               f"La vitesse moyenne passe de {fr(R0['omega_mean_rad_s'],1)} à {fr(R90['omega_mean_rad_s'],1)} rad/s et le courant moyen de {fr(R0['current_mean'],3)} à {fr(R90['current_mean'],3)} A ; "
               f"l'ondulation de vitesse crête à crête passe de {fr(R0['omega_p2p_rad_s'],1)} rad/s à zéro.",
               "L'ondulation de flux due à la flèche module le couple et la vitesse ; quand elle disparaît, le moteur tourne un peu plus vite et consomme un peu moins. Cette explication n'est pas démontrée par un bilan d'énergie.",
               f"Tableau {T_ELEC}.",
               "Effet faible (0,45 % sur la vitesse) ; aucun bilan de puissance n'a été calculé.",
               "Calculer la puissance électrique et mécanique par angle si cet effet doit être exploité.")

# ── 11. Uncertainty ─────────────────────────────────────────────────────
h1("11. Incertitudes et limites")
para("La simulation est déterministe : avec les mêmes graines, elle redonne les mêmes valeurs. Les incertitudes ci-dessous portent sur l'estimation des indicateurs à partir "
     "d'un enregistrement fini et bruité, pas sur la validité du modèle. Elles sont évaluées selon les principes du JCGM 100 (GUM), sans prétention de conformité.")
table(["Composante (courant 1x)", "Type", "Évaluation", "Valeur"], [
    ["Dispersion entre 5 blocs consécutifs de 1 000 échantillons", "A", "écart type des estimations / √5", f"au plus {fr(uA_max*1e3,3)} mA"],
    [f"Bruit blanc du capteur (σ = {fr(cs['_noiseStdDev'],3)} A) sur N = 5 000", "B", "σ · √(2/N)", f"{fr(cs['_noiseStdDev']*math.sqrt(2/5000)*1e3,3)} mA"],
    [f"Quantification ({fr(cs['_resolution'],3)} A, loi rectangulaire)", "B", "(q/√12) · √(2/N)", f"{fr(cs['_resolution']/math.sqrt(12)*math.sqrt(2/5000)*1e3,4)} mA"],
    ["Incertitude composée u_c", "", "somme quadratique", f"{fr(min(r['current_1x_uc'] for r in rows)*1e3,3)} à {fr(max(r['current_1x_uc'] for r in rows)*1e3,3)} mA"],
    ["Incertitude élargie U", "", "k = 2", f"{fr(min(U_all)*1e3,2)} à {fr(max(U_all)*1e3,2)} mA"],
], widths=[6.5, 1.2, 4.5, 4.3], size=8.5, caption="Bilan d'incertitude de la composante 1x du courant.")
para("Les blocs ne sont pas des répétitions indépendantes de l'essai : la composante A mesure la stabilité de l'enregistrement, pas la répétabilité. "
     "Les accélérations (σ = 0,001 m/s²) et les grandeurs internes sans bruit ont des incertitudes d'estimation négligeables devant les effets discutés ; elles ne sont pas détaillées.")
para("Non évalués, ou seulement en partie :", bold_lead="")
bullets([
    ("Erreur numérique du solveur. ", f"évaluée seulement pour l'accélération 1x (surestimée de {fr(bias_pct,1)} %, section 10.5). Près de la résonance, l'Euler implicite ajoute aussi de l'amortissement : "
     f"ζ effectif {fr(hc['effective_zeta'],3)} au lieu de {fr(hc['nominal_zeta'],2)}. Pour le courant et la vitesse, aucune étude de convergence en pas de temps n'a été faite sur ce graphe ; "
     "le solveur a été vérifié à part sur le transitoire du moteur seul (report/phase7/phase7-solver-certification.md)."),
    ("Incertitude de modèle. ", "aucune comparaison avec un moteur réel ; la raideur de roulement (2 000 N/m) et la raideur UMP (4 000 N/m) sont des choix de modèle. "
     "Avec la raideur précédente de 100 000 N/m, la flèche était de 1,3 µm (révision A)."),
    ("Répétabilité. ", "une seule exécution par angle, une seule graine."),
    ("Dépendance à l'historique. ", "la session continue d'un angle à l'autre ; l'effet de l'ordre des angles n'a pas été testé."),
])
para("Confiance : élevée pour les lois établies dans le modèle (H1, H2, H3 corrigée) ; aucune pour une transposition à un RS-385 physique sans validation sur banc.")

# ── 12. Anomalies ───────────────────────────────────────────────────────
h1("12. Anomalies et écarts")
table(["Id", "Description", "Effet", "Suite"], [
    ["A1", f"Force Z moyenne : terme de {fr(np.mean(fz_unexp),4)} N · cos(pitch) non expliqué (section 10.3).", "H4 rejetée en l'état", "R1"],
    ["A2", "Rotor Eccentricity relié à la turbine, sévérité 0.", "Aucun effet sur les mesures ; le monter ajouterait une 1x du courant indépendante du pitch.", "aucune"],
    ["A3", f"Rév. A : moyennes calculées sur un nombre non entier de tours. accZ moyenne {fr(revA0['aZ_dc'],4)} m/s² à 0° (rév. B : {fr(R0['aZ_mean'],4)}) ; "
           f"accY moyenne jusqu'à {fr(max(abs(x['aY_dc']) for x in rev_a),3)} m/s² (rév. B : moins de 10⁻⁴).", "L'écart de 0,02 à 0,03 m/s² attribué au carter était un biais de calcul.", "corrigé"],
    ["A4", f"Rév. A : force Z moyenne {fr(revA0['FZ_dc'],3)} N à 0° (rév. B : {fr(R0['forceZ_mean'],4)} N), même cause ; la rév. A la présentait comme la somme du poids et de l'UMP.", "Décomposition erronée.", "corrigé"],
    ["A5", f"Rév. A : courant 2x {fr(revA0['I_2x']*1e3,1)} mA à 0° (rév. B : {fr(R0['current_2x']*1e3,2)} mA), fuite de la 1x dans l'estimation à 2f₁.", f"Surestimation de {fr((revA0['I_2x']/R0['current_2x']-1)*100,0)} %.", "corrigé"],
    ["A6", "Rév. A : composante 1x des accélérations dite constante.", f"Elle croît de {fr((acc['aY_1x_ratio_90_over_0']-1)*100,1)} % (section 10.5).", "corrigé"],
    ["A7", "Rév. A, tableau des nœuds : attitude « yaw 21,2°, pitch −83,91° ».", f"Le fichier enregistré porte yaw {fr(attitude['_yaw'],2)}°, pitch {fr(attitude['_pitch'],1)}° ; la valeur citée venait d'un autre état du Studio.", "corrigé"],
    ["A8", "Rév. A : le lien moteur vers IMU devait encore être enregistré.", "Le fichier mesuré contient ce lien (node_6.world vers node_12.parentWorld).", "corrigé"],
    ["A9", "Séries brutes et captures dans un dossier temporaire de session après l'essai.", "Risque de perte ; copiées dans data/pitch-sweep/ avec empreintes.", "corrigé"],
    ["A10", "Rév. B : solveur d'intégration « non relevé ».", "L'essai n'était pas reproductible à partir du seul rapport ; renseigné en section 5.", "corrigé"],
    ["A11", "Accélération 1x dépendante du pas de temps (Euler implicite du carter, force figée).", f"Amplitudes 1x de accY surestimées de {fr(bias_pct,1)} % ; loi en pitch inchangée.", "R3"],
], widths=[1, 7.5, 5.8, 2.2], size=8, caption="Anomalies et écarts relevés.")

# ── 13. Acceptance ──────────────────────────────────────────────────────
h1("13. Évaluation d'acceptation et de conformité")
para("Aucun critère d'acceptation ni aucune règle de décision n'ont été fournis pour cet essai. Aucun statut PASS ou FAIL n'est attribué.")
table(["Paramètre", "Exigence", "Valeur", "Incertitude", "Statut"], [
    ["Composante 1x du courant", "Non fournie", f"{fr(i1_0,4)} A à 0°", f"U = {fr(R0['current_1x_U_k2']*1e3,2)} mA (k = 2)", "NOT APPLICABLE"],
    ["Écart à la loi en cosinus", "Non fournie", f"{fr(cos_anch['residual_max_abs_pct_of_I1_0'],2)} % de I₁ₓ(0°)", "section 11", "NOT APPLICABLE"],
    ["Gravité lue par l'IMU", "Non fournie", "écarts inférieurs à 10⁻⁴ m/s²", "négligeable", "NOT APPLICABLE"],
], widths=[3.8, 2.4, 3.8, 3.5, 3], size=8.5, caption="Évaluation d'acceptation.")

# ── 14. Conclusions ─────────────────────────────────────────────────────
h1("14. Conclusions")
para("Dans le modèle SpikyPanda du RS-385 tel que configuré :")
bullets([
    f"la composante 1x du courant due à la flèche du rotor suit cos(pitch) à {fr(cos_anch['residual_max_abs_pct_of_I1_0'],2)} % près de sa valeur à 0° et disparaît à 90° (H1 vérifiée) ;",
    "l'accéléromètre fixé au repère du moteur lit la projection de la gravité, ce qui permet de connaître l'orientation de l'arbre (H2 vérifiée) ;",
    "la composante 1x des accélérations vient du balourd ; elle ne dépend du pitch qu'à travers la vitesse, selon ω⁴ (H3 vérifiée à cette correction près) ;",
    f"la force radiale Z moyenne contient une contribution de {fr(np.mean(fz_unexp),4)} N · cos(pitch) non identifiée (H4 rejetée en l'état) ;",
    "plusieurs valeurs de la révision A sont corrigées ; la conclusion principale de la révision A (loi en cosinus du courant 1x) est confirmée.",
])
para("Ces conclusions portent sur le modèle. Elles ne valent pas pour un moteur RS-385 réel tant que le modèle n'a pas été comparé à un banc.")

# ── 15. Recommendations ─────────────────────────────────────────────────
h1("15. Recommandations")
table(["Id", "Recommandation", "Motif"], [
    ["R1", "Enregistrer séparément chaque contribution à la force radiale Z et à l'excentricité agrégée par le moteur, pour identifier le terme de l'anomalie A1.", "A1"],
    ["R2", "Refaire le balayage avec une remise à zéro par angle, plusieurs graines et une durée d'enregistrement plus longue.", "sections 10.1 et 11"],
    ["R3", "Faire une étude de convergence en pas de temps (20, 40, 80 µs) et intégrer le carter avec un schéma d'ordre supérieur, ou avec le solveur commun.", "A11, section 11"],
    ["R4", "Comparer à un banc RS-385 réel incliné de 0 à 90° (courant 1x, IMU), après mesure de la raideur de roulement.", "section 11, incertitude de modèle"],
    ["R5", "Réduire ou couper le balourd pour étudier une éventuelle signature vibratoire liée à la gravité.", "section 10.5"],
    ["R6", "Désigner un vérificateur technique et une autorité d'approbation, et fixer la confidentialité.", "section 1"],
], widths=[1, 12.5, 3], size=8.5, caption="Recommandations, distinctes des constats.")

# ── 16. References ──────────────────────────────────────────────────────
h1("16. Références")
bullets([
    "JCGM 100:2008, Évaluation des données de mesure : guide pour l'expression de l'incertitude de mesure (GUM). Cité pour la méthode, sans conformité revendiquée.",
    "report/rs385/rs385-dc-report.md : chaîne RS-385 complète, hypothèses et mesures antérieures (4 décembre 2026).",
    "report/rs385/README.md : description du graphe complet.",
    "packages/dev/plugins/physics/src/electric/motor-dc/dynamic.node.ts : modulation de flux et force radiale du moteur.",
    "packages/dev/plugins/physics/src/mechanical/load/turbine-payload.node.ts et mechanical/fault/rotor-imbalance.node.ts : poids de la turbine et balourd.",
    "Révision A de ce rapport : commit b7308a4 du dépôt spikypanda.",
])

# ── Manifest and structured model ───────────────────────────────────────
artifacts = []


def add(aid, rel, media, desc, sources):
    path = ROOT / rel
    artifacts.append({"id": aid, "file": rel, "mediaType": media, "description": desc, "version": REV,
                      "created": TODAY.isoformat(), "sources": sources, "sha256": sha256(path), "bytes": path.stat().st_size})


add("EUT-graph", "graphs/rs385-pitch-sweep.spikypanda", "application/json", "Graph measured (Studio save graph (4).json)", [])
for p in P:
    add(f"D{p:02d}", f"data/pitch-sweep/raw/pitch_{p}.json", "application/json", f"sweep_run result, pitch {p} deg (not versioned)", ["EUT-graph"])
add("T-A-out", "data/pitch-sweep/derived/indicators-rev-a.json", "application/json", "Indicators, revision A method", [f"D{p:02d}" for p in P])
add("T-B-out", "data/pitch-sweep/derived/indicators-rev-b.json", "application/json", "Indicators, revision B method", [f"D{p:02d}" for p in P])
add("T-B-checks", "data/pitch-sweep/derived/checks-rev-b.json", "application/json", "Integrity and law checks", ["T-B-out"])
add("T-C-integration", "data/pitch-sweep/derived/integration-rev-c.json", "application/json", "Integration schemes and their effect on the 1x acceleration", ["EUT-graph", "T-B-out"])
for script, desc in (("acquisition/sweep2.mjs", "Acquisition script (MCP)"), ("acquisition/session.mjs", "MCP session helper"), ("acquisition/ids.mjs", "Node id resolver"),
                     ("acquisition/rev-a-analyze.py", "Revision A processing"), ("analyze.py", "Revision B processing"), ("figures.py", "Figures 7 to 11"), ("integration.py", "Revision C integration check"), ("build_report.py", "This document")):
    add("S-" + Path(script).stem, f"scripts/pitch-sweep/{script}", "text/plain", desc, [])
for f in sorted((IMG).glob("*.png")):
    add("F-" + f.stem, f"images/pitch-sweep/{f.name}", "image/png", "Widget capture or graph export (revision A assets)", ["EUT-graph"])
for f in sorted((IMG / "rev-b").glob("*")):
    add("F-" + f.stem + f.suffix, f"images/pitch-sweep/rev-b/{f.name}", "image/svg+xml" if f.suffix == ".svg" else "image/png", "Revision B figure", ["T-B-out", "T-B-checks"])

# ── 17. Appendices ──────────────────────────────────────────────────────
h1("17. Annexes")
h2("17.1 Reproduction")
para("Recalcul des indicateurs, des figures et de ce document à partir des séries brutes (depuis report/rs385) :")
for cmd in ("python -I scripts/pitch-sweep/analyze.py", "python -I scripts/pitch-sweep/figures.py", "python -I scripts/pitch-sweep/integration.py", "python -I scripts/pitch-sweep/build_report.py"):
    para(cmd, mono=True, size=9)
para("Nouvelle acquisition : ouvrir le Studio servi par le broker (http://localhost:3000/node-editor-v2/index.html), charger graphs/rs385-pitch-sweep.spikypanda, "
     "garder les tuiles des widgets visibles à l'écran, puis exécuter scripts/pitch-sweep/acquisition/sweep2.mjs avec Node, depuis un dossier de travail : le script écrit sweep2/ et widgets-pitch/ dans le dossier courant.")
h2("17.2 Manifeste des artefacts")
para("Le manifeste complet, avec les empreintes SHA-256 entières, est dans pitch-sweep.manifest.json. Le modèle structuré du rapport (entités et liens de traçabilité) est dans pitch-sweep.report.json.")

man_rows = [[a["id"], a["file"], a["sha256"][:20] + "…"] for a in artifacts]
table(["Id", "Fichier (report/rs385/)", "SHA-256 (début)"], man_rows, widths=[3.4, 8.6, 4.5], size=7, caption="Artefacts et empreintes (hors ce document et son modèle structuré, listés dans le manifeste).", mono_cols=(1, 2))

para("Fin du document.", size=8.5, color=C_MUTED, italic=True, align=WD_ALIGN_PARAGRAPH.CENTER)

# Ask Word to refresh the fields (TOC, page counts) on open.
settings = doc.settings.element
hy = OxmlElement("w:autoHyphenation")
hy.set(qn("w:val"), "true")
settings.append(hy)
lang = OxmlElement("w:lang")
lang.set(qn("w:val"), "fr-FR")
st["Normal"].element.get_or_add_rPr().append(lang)
uf = OxmlElement("w:updateFields")
uf.set(qn("w:val"), "true")
settings.append(uf)
doc.core_properties.title = "RS-385 : effet du pitch sur les signatures (modèle)"
doc.core_properties.subject = f"{REF} rév. {REV}"
doc.core_properties.author = ORG
doc.core_properties.comments = f"Statut {STATUS}"
doc.save(OUT_DOCX)

model = {
    "ReportMetadata": {"id": REF, "revision": REV, "status": "DRAFT", "category": "CR", "language": "fr", "date": TODAY.isoformat(),
                       "organization": ORG, "confidentiality": None, "reviewer": None, "approver": None,
                       "skill": "industrial-scientific-report 1.0.0", "supersedes": {"revision": "B", "commit": "99feb21"}},
    "EquipmentUnderTest": {"id": "EUT-graph", "kind": "numerical model", "nodes": len(graph["model"]["nodes"]), "connections": len(graph["model"]["connections"])},
    "ExperimentalProtocol": {"id": "PROT-1", "script": "S-sweep2", "pitches_deg": P, "dt_s": 8e-5, "settleSteps": 5000, "captureSteps": 5000, "repetitions": 1,
                             "integration": {"motor": integ_c["motor"], "housing": hc, "source": integ_c["source"]}},
    "DatasetReference": [a for a in artifacts if a["id"].startswith("D")],
    "ProcessingOperation": [
        {"id": "T-A", "inputs": [f"D{p:02d}" for p in P], "output": "T-A-out", "script": "S-rev-a-analyze"},
        {"id": "T-B", "inputs": [f"D{p:02d}" for p in P], "output": ["T-B-out", "T-B-checks"], "script": "S-analyze"},
        {"id": "T-F", "inputs": ["T-B-out", "T-B-checks"], "output": "rev-b figures", "script": "S-figures"},
        {"id": "T-C", "inputs": ["EUT-graph", "T-B-out"], "output": "T-C-integration", "script": "S-integration"}],
    "Hypothesis": [{"id": "H1", "status": "supported in model"}, {"id": "H2", "status": "supported in model"},
                   {"id": "H3", "status": "supported with omega^4 correction"}, {"id": "H4", "status": "rejected as stated"}],
    "ComputedIndicator": [{"id": "IND-I1x-0", "value_A": i1_0, "U_k2_A": R0["current_1x_U_k2"], "source": "T-B-out"},
                          {"id": "IND-cos-residual", "value_pct": cos_anch["residual_max_abs_pct_of_I1_0"], "source": "T-B-checks"},
                          {"id": "IND-FZ-unexplained", "value_N_per_cos": float(np.mean(fz_unexp)), "source": "T-B-checks"},
                          {"id": "IND-acc1x-ratio", "observed": acc["aY_1x_ratio_90_over_0"], "expected": acc["expected_accel_ratio_90_over_0"], "source": "T-B-checks"}],
    "ScientificFigure": [{"id": f"FIG{n}", "number": n} for n in range(1, fig_no[0] + 1)],
    "Anomaly": [{"id": f"A{i}"} for i in range(1, 12)],
    "Conclusion": [{"id": "C1", "evidence": ["IND-I1x-0", "IND-cos-residual", "FIG7"]}, {"id": "C2", "evidence": ["T-B-checks", "FIG10"]},
                   {"id": "C3", "evidence": ["IND-acc1x-ratio", "FIG11"]}, {"id": "C4", "evidence": ["IND-FZ-unexplained", "FIG9"]}],
    "Recommendation": [{"id": f"R{i}"} for i in range(1, 7)],
    "AcceptanceCriterion": [],
}
OUT_MODEL.write_text(json.dumps(model, indent=1, ensure_ascii=False), encoding="utf-8")
add("REPORT-docx", OUT_DOCX.name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "This report, revision C", ["T-B-out", "T-B-checks"])
add("REPORT-model", OUT_MODEL.name, "application/json", "Structured report model", [])
OUT_MANIFEST.write_text(json.dumps({"report": REF, "revision": REV, "artifacts": artifacts}, indent=1, ensure_ascii=False), encoding="utf-8")
print(f"{OUT_DOCX.name}: {fig_no[0]} figures, {tab_no[0]} tables, {eq_no[0]} equations, {len(artifacts)} artifacts")
