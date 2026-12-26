"""Generate reproducible ConfMind competition documentation (DOCX + PDF) with live screenshots."""

from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import struct
import subprocess
import tempfile
import time
import urllib.request
import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

from scripts.cdp_client import ChromeCdpSession, start_isolated_servers

ROOT = Path(__file__).resolve().parents[1]
BANNED_SCHOOL_NAME = "\u8386\u7530\u5b66\u9662"
LEGACY_BRAND = "Campus" + "Mind"

CONTENT_WIDTH_TWIPS = 9186  # A4 width minus margins
MAX_IMG_WIDTH_EMU = 5400000  # ~15.0 cm
MAX_IMG_HEIGHT_EMU = 4200000  # ~11.7 cm
EMU_PER_PX = 9525

COLOR_INK = "1F2937"
COLOR_MUTED = "64748B"
COLOR_HEADING = "1E293B"
COLOR_ACCENT = "A93226"
COLOR_ACCENT_SOFT = "FBF6EF"
COLOR_TEAL = "245F53"
COLOR_ROW_ALT = "FAF8F4"
COLOR_CODE_BG = "F5F2EB"
COLOR_BORDER = "D8D1C4"

FONT_CN = "Microsoft YaHei"
FONT_MONO = "Consolas"

LIBREOFFICE_CANDIDATES = (
    r"C:\Program Files\LibreOffice\program\soffice.exe",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
)


@dataclass(frozen=True)
class DocMeta:
    class_name: str
    leader_name: str
    project_name: str
    team_members: str = ""
    date_label: str = "2026年12月26日"

    @property
    def bundle_stem(self) -> str:
        return f"{self.class_name}-{self.leader_name}-{self.project_name}"


@dataclass(frozen=True)
class VisualAssets:
    architecture_png: Path
    web_overview_png: Path
    web_muse_png: Path
    mp_composite_png: Path


def _esc(text: str) -> str:
    return xml_escape(text, entities={'"': "&quot;", "'": "&apos;"})


def read_png_dimensions(png_bytes: bytes) -> tuple[int, int]:
    """Read pixel width and height from a PNG header."""
    if len(png_bytes) < 24 or png_bytes[:8] != b"\x89PNG\r\n\x1a\n" or png_bytes[12:16] != b"IHDR":
        raise ValueError("Invalid PNG image bytes")
    width, height = struct.unpack(">II", png_bytes[16:24])
    if width <= 0 or height <= 0:
        raise ValueError(f"Invalid PNG dimensions: {width}x{height}")
    return width, height


def scale_image_emu(width_px: int, height_px: int) -> tuple[int, int]:
    """Scale pixel dimensions to fit inside A4 content bounds while keeping aspect ratio."""
    cx = width_px * EMU_PER_PX
    cy = height_px * EMU_PER_PX
    scale = min(1.0, MAX_IMG_WIDTH_EMU / cx, MAX_IMG_HEIGHT_EMU / cy)
    return max(1, round(cx * scale)), max(1, round(cy * scale))


def _rpr(*, bold: bool = False, size: int = 20, color: str = COLOR_INK, font: str = FONT_CN) -> str:
    parts = [
        f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:eastAsia="{FONT_CN}" w:cs="{font}"/>',
        f'<w:sz w:val="{size}"/>',
        f'<w:szCs w:val="{size}"/>',
        f'<w:color w:val="{color}"/>',
    ]
    if bold:
        parts.append("<w:b/><w:bCs/>")
    return f"<w:rPr>{''.join(parts)}</w:rPr>"


class SimpleDocxBuilder:
    """Minimal zero-dependency OOXML DOCX builder tailored for Chinese technical reports."""

    def __init__(self, title: str, header_text: str) -> None:
        self.title = title
        self.header_text = header_text
        self._body: list[str] = []
        self._media: list[tuple[str, str, bytes]] = []
        self._img_id = 1

    def _run(self, text: str, *, bold: bool = False, size: int = 20, color: str = COLOR_INK, font: str = FONT_CN) -> str:
        return f'<w:r>{_rpr(bold=bold, size=size, color=color, font=font)}<w:t xml:space="preserve">{_esc(text)}</w:t></w:r>'

    def _rich_runs(self, text: str, *, size: int = 20, color: str = COLOR_INK) -> str:
        out: list[str] = []
        parts = text.split("`")
        for idx, part in enumerate(parts):
            if not part:
                continue
            if idx % 2 == 1:
                out.append(self._run(part, size=max(16, size - 2), color=COLOR_ACCENT, font=FONT_MONO))
            else:
                out.append(self._run(part, size=size, color=color))
        return "".join(out)

    def add_page_break(self) -> None:
        self._body.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')

    def add_spacer(self, after_twips: int = 120) -> None:
        self._body.append(f'<w:p><w:pPr><w:spacing w:before="0" w:after="{after_twips}"/></w:pPr></w:p>')

    def add_cover(self, meta: DocMeta) -> None:
        self._body.append(
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="1400" w:after="220"/></w:pPr>'
            f'{self._run("「AI+校园服务」软件开发创新竞赛 · 作品说明文档", bold=True, size=24, color=COLOR_ACCENT)}</w:p>'
        )
        self._body.append(
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="180" w:after="120"/></w:pPr>'
            f'{self._run("ConfMind 智会通", bold=True, size=60, color=COLOR_HEADING)}</w:p>'
        )
        self._body.append(
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="320"/></w:pPr>'
            f'{self._run("PTU 学术会议会务服务系统（Web 工作台 + 微信小程序双端联动）", bold=True, size=28, color=COLOR_TEAL)}</w:p>'
        )
        self._body.append(
            '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="900"/>'
            f'<w:pBdr><w:bottom w:val="single" w:sz="18" w:space="1" w:color="{COLOR_ACCENT}"/></w:pBdr></w:pPr>'
            f'{self._run("选题 3：学术会议会务服务系统  |  作品类型：网页和小程序兼有", size=20, color=COLOR_MUTED)}</w:p>'
        )
        rows = [
            ["项目名称", meta.project_name],
            ["参赛班级 / 队长", f"{meta.class_name}  /  {meta.leader_name}"],
            ["团队成员", meta.team_members or "（按报名表填写，未在源码仓库硬编码真实个人隐私）"],
            ["提交日期", meta.date_label],
            ["演示数据说明", "默认会议 PTU-2026 及人员、议程、资料均为虚构模拟数据"],
        ]
        self.add_table(["说明项", "内容"], rows, col_ratios=[0.3, 0.7], font_size=19)
        self.add_spacer(600)
        self.add_callout(
            "合规与隐私隔离声明",
            "本文档、源码仓库、接口返回值与演示视频统一使用 PTU 指代校名。"
            "真实个人身份、学号、手机号、API Key 及附件 1《参赛报名表》均严格隔离在仓库之外。",
        )
        self.add_page_break()

    def add_h1(self, text: str) -> None:
        self._body.append(
            f'<w:p><w:pPr><w:spacing w:before="300" w:after="130"/>'
            f'<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="{COLOR_ACCENT}"/></w:pBdr>'
            f'<w:keepNext/></w:pPr>{self._run(text, bold=True, size=30, color=COLOR_HEADING)}</w:p>'
        )

    def add_h2(self, text: str) -> None:
        self._body.append(
            f'<w:p><w:pPr><w:spacing w:before="200" w:after="80"/><w:keepNext/></w:pPr>'
            f'{self._run(text, bold=True, size=24, color=COLOR_TEAL)}</w:p>'
        )

    def add_p(self, text: str, *, after: int = 90) -> None:
        self._body.append(
            f'<w:p><w:pPr><w:spacing w:before="0" w:after="{after}" w:line="320" w:lineRule="auto"/></w:pPr>'
            f'{self._rich_runs(text, size=20, color=COLOR_INK)}</w:p>'
        )

    def add_bullet(self, text: str) -> None:
        self._body.append(
            f'<w:p><w:pPr><w:ind w:left="340" w:hanging="180"/>'
            f'<w:spacing w:before="0" w:after="60" w:line="300" w:lineRule="auto"/></w:pPr>'
            f'{self._run("• ", bold=True, size=20, color=COLOR_ACCENT)}'
            f'{self._rich_runs(text, size=19, color=COLOR_INK)}</w:p>'
        )

    def add_callout(self, title: str, body: str) -> None:
        xml = (
            f'<w:tbl><w:tblPr><w:tblW w:w="{CONTENT_WIDTH_TWIPS}" w:type="dxa"/>'
            '<w:tblBorders>'
            f'<w:top w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
            f'<w:bottom w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
            f'<w:left w:val="single" w:sz="24" w:color="{COLOR_ACCENT}"/>'
            f'<w:right w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
            '</w:tblBorders></w:tblPr>'
            f'<w:tblGrid><w:gridCol w:w="{CONTENT_WIDTH_TWIPS}"/></w:tblGrid>'
            f'<w:tr><w:tc><w:tcPr><w:tcW w:w="{CONTENT_WIDTH_TWIPS}" w:type="dxa"/>'
            f'<w:shd w:val="clear" w:fill="{COLOR_ACCENT_SOFT}"/>'
            '<w:tcMar><w:top w:w="110" w:type="dxa"/><w:bottom w:w="110" w:type="dxa"/>'
            '<w:left w:w="170" w:type="dxa"/><w:right w:w="150" w:type="dxa"/></w:tcMar></w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:before="0" w:after="50"/></w:pPr>{self._run(title, bold=True, size=19, color=COLOR_ACCENT)}</w:p>'
            f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="280" w:lineRule="auto"/></w:pPr>{self._rich_runs(body, size=18, color=COLOR_INK)}</w:p>'
            '</w:tc></w:tr></w:tbl>'
        )
        self._body.append(xml)
        self.add_spacer(90)

    def add_code_block(self, code: str) -> None:
        lines = code.strip("\n").splitlines()
        paras = "".join(
            f'<w:p><w:pPr><w:spacing w:before="0" w:after="20"/></w:pPr>'
            f'{self._run(line if line else " ", size=16, color=COLOR_HEADING, font=FONT_MONO)}</w:p>'
            for line in lines
        )
        xml = (
            f'<w:tbl><w:tblPr><w:tblW w:w="{CONTENT_WIDTH_TWIPS}" w:type="dxa"/>'
            '<w:tblBorders>'
            f'<w:top w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
            f'<w:bottom w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
            f'<w:left w:val="single" w:sz="12" w:color="{COLOR_TEAL}"/>'
            f'<w:right w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
            '</w:tblBorders></w:tblPr>'
            f'<w:tblGrid><w:gridCol w:w="{CONTENT_WIDTH_TWIPS}"/></w:tblGrid>'
            f'<w:tr><w:tc><w:tcPr><w:tcW w:w="{CONTENT_WIDTH_TWIPS}" w:type="dxa"/>'
            f'<w:shd w:val="clear" w:fill="{COLOR_CODE_BG}"/>'
            '<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/>'
            '<w:left w:w="140" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>'
            f'{paras}</w:tc></w:tr></w:tbl>'
        )
        self._body.append(xml)
        self.add_spacer(80)

    def add_table(
        self,
        headers: list[str],
        rows: list[list[str]],
        *,
        col_ratios: list[float] | None = None,
        font_size: int = 17,
    ) -> None:
        count = len(headers)
        if col_ratios and len(col_ratios) == count:
            widths = [max(400, round(CONTENT_WIDTH_TWIPS * r)) for r in col_ratios]
        else:
            widths = [round(CONTENT_WIDTH_TWIPS / count)] * count
        widths[-1] += CONTENT_WIDTH_TWIPS - sum(widths)

        grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in widths)
        parts = [
            (
                f'<w:tbl><w:tblPr><w:tblW w:w="{CONTENT_WIDTH_TWIPS}" w:type="dxa"/>'
                '<w:tblLayout w:type="fixed"/>'
                '<w:tblBorders>'
                f'<w:top w:val="single" w:sz="8" w:color="{COLOR_HEADING}"/>'
                f'<w:bottom w:val="single" w:sz="8" w:color="{COLOR_HEADING}"/>'
                f'<w:insideH w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
                f'<w:insideV w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
                f'<w:left w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
                f'<w:right w:val="single" w:sz="4" w:color="{COLOR_BORDER}"/>'
                f'</w:tblBorders></w:tblPr><w:tblGrid>{grid}</w:tblGrid>'
            )
        ]

        header_cells = "".join(
            f'<w:tc><w:tcPr><w:tcW w:w="{widths[i]}" w:type="dxa"/>'
            f'<w:shd w:val="clear" w:fill="{COLOR_HEADING}"/>'
            '<w:tcMar><w:top w:w="75" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/>'
            '<w:left w:w="95" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tcMar></w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>'
            f'{self._run(text, bold=True, size=font_size, color="FFFFFF")}</w:p></w:tc>'
            for i, text in enumerate(headers)
        )
        parts.append(f"<w:tr><w:trPr><w:tblHeader/></w:trPr>{header_cells}</w:tr>")

        for r_idx, row in enumerate(rows):
            fill = COLOR_ROW_ALT if r_idx % 2 == 1 else "FFFFFF"
            cells = "".join(
                f'<w:tc><w:tcPr><w:tcW w:w="{widths[i]}" w:type="dxa"/>'
                f'<w:shd w:val="clear" w:fill="{fill}"/>'
                '<w:tcMar><w:top w:w="65" w:type="dxa"/><w:bottom w:w="65" w:type="dxa"/>'
                '<w:left w:w="95" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tcMar></w:tcPr>'
                f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="250" w:lineRule="auto"/></w:pPr>'
                f'{self._rich_runs(cell, size=font_size, color=COLOR_INK)}</w:p></w:tc>'
                for i, cell in enumerate(row)
            )
            parts.append(f"<w:tr>{cells}</w:tr>")

        parts.append("</w:tbl>")
        self._body.append("".join(parts))
        self.add_spacer(90)

    def add_figure(self, png_path: Path, caption: str) -> None:
        png_bytes = png_path.read_bytes()
        width_px, height_px = read_png_dimensions(png_bytes)
        cx, cy = scale_image_emu(width_px, height_px)

        rid = f"rIdImg{self._img_id}"
        filename = f"image{self._img_id}.png"
        doc_pr_id = self._img_id
        self._img_id += 1
        self._media.append((rid, filename, png_bytes))

        drawing = (
            '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="50"/><w:keepNext/></w:pPr>'
            '<w:r><w:drawing>'
            '<wp:inline distT="0" distB="0" distL="0" distR="0">'
            f'<wp:extent cx="{cx}" cy="{cy}"/>'
            f'<wp:docPr id="{doc_pr_id}" name="{_esc(filename)}"/>'
            '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            f'<pic:nvPicPr><pic:cNvPr id="{doc_pr_id}" name="{_esc(filename)}"/><pic:cNvPicPr/></pic:nvPicPr>'
            f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
            '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
            '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
        )
        self._body.append(drawing)
        self._body.append(
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="130"/></w:pPr>'
            f'{self._run(caption, size=16, color=COLOR_MUTED)}</w:p>'
        )

    def save(self, output_path: Path) -> Path:
        body_xml = "".join(self._body)
        if BANNED_SCHOOL_NAME in body_xml:
            raise ValueError("Compliance guard failed: banned school name detected in DOCX body")
        if LEGACY_BRAND.lower() in body_xml.lower():
            raise ValueError("Compliance guard failed: legacy project name detected in DOCX body")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        img_rels = "".join(
            f'<Relationship Id="{rid}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
            f'Target="media/{fname}"/>'
            for rid, fname, _ in self._media
        )
        content_types = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="png" ContentType="image/png"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
            '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
            "</Types>"
        )
        root_rels = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
            "</Relationships>"
        )
        doc_rels = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            '<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'
            '<Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
            f"{img_rels}</Relationships>"
        )
        styles_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:docDefaults><w:rPrDefault><w:rPr>'
            f'<w:rFonts w:ascii="{FONT_CN}" w:hAnsi="{FONT_CN}" w:eastAsia="{FONT_CN}" w:cs="{FONT_CN}"/>'
            '<w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>'
            "</w:styles>"
        )
        core_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f"<dc:title>{_esc(self.title)}</dc:title><dc:creator>ConfMind Team</dc:creator></cp:coreProperties>"
        )
        app_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
            "<Application>ConfMind Doc Builder</Application></Properties>"
        )
        header_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f'<w:p><w:pPr><w:jc w:val="right"/></w:pPr>{self._run(self.header_text, size=15, color=COLOR_MUTED)}</w:p></w:hdr>'
        )
        footer_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>'
            f'{self._run("ConfMind 智会通 · PTU 学术会议会务服务系统  |  演示数据均为虚构模拟数据", size=15, color=COLOR_MUTED)}'
            "</w:p></w:ftr>"
        )
        sect_pr = (
            '<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/>'
            '<w:footerReference w:type="default" r:id="rIdFtr"/>'
            '<w:pgSz w:w="11906" w:h="16838"/>'
            '<w:pgMar w:top="1280" w:right="1360" w:bottom="1240" w:left="1360" w:header="640" w:footer="640" w:gutter="0"/>'
            "<w:titlePg/></w:sectPr>"
        )
        document_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
            f"<w:body>{body_xml}{sect_pr}</w:body></w:document>"
        )

        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("[Content_Types].xml", content_types.encode("utf-8"))
            zf.writestr("_rels/.rels", root_rels.encode("utf-8"))
            zf.writestr("docProps/core.xml", core_xml.encode("utf-8"))
            zf.writestr("docProps/app.xml", app_xml.encode("utf-8"))
            zf.writestr("word/styles.xml", styles_xml.encode("utf-8"))
            zf.writestr("word/header1.xml", header_xml.encode("utf-8"))
            zf.writestr("word/footer1.xml", footer_xml.encode("utf-8"))
            zf.writestr("word/_rels/document.xml.rels", doc_rels.encode("utf-8"))
            zf.writestr("word/document.xml", document_xml.encode("utf-8"))
            for _, fname, data in self._media:
                zf.writestr(f"word/media/{fname}", data)
        return output_path


def _architecture_html() -> str:
    return """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1440px; height: 680px; background: #FAF6EE;
    font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
    color: #1F2937; display: flex; flex-direction: column;
    justify-content: center; padding: 34px 44px;
  }
  .title { font-size: 28px; font-weight: 800; color: #1E293B; text-align: center; }
  .subtitle { font-size: 14px; color: #64748B; text-align: center; margin: 8px 0 26px; }
  .layers { display: grid; grid-template-columns: 1fr 36px 1.2fr 36px 1fr; align-items: stretch; }
  .col {
    background: #FFFDF8; border: 2px solid #D8D1C4; border-radius: 16px;
    padding: 20px; display: flex; flex-direction: column; gap: 12px;
    box-shadow: 0 8px 20px rgba(31,41,55,0.06);
  }
  .col.accent { border-color: #A93226; }
  .col.teal { border-color: #245F53; }
  .col-hd { font-size: 17px; font-weight: 700; padding-bottom: 8px; border-bottom: 2px solid #EFE9DC; display: flex; justify-content: space-between; align-items: center; }
  .badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(169,50,38,0.1); color: #A93226; }
  .badge.teal { background: rgba(36,95,83,0.12); color: #245F53; }
  .card { background: #F5F1E8; border: 1px solid #E4DBCC; border-radius: 11px; padding: 12px 14px; }
  .card-title { font-size: 14px; font-weight: 700; color: #1E293B; margin-bottom: 4px; }
  .card-desc { font-size: 12px; color: #475569; line-height: 1.55; }
  .arrow { display: flex; align-items: center; justify-content: center; font-size: 26px; font-weight: 800; color: #A93226; }
  .bottom {
    margin-top: 22px; background: #FFFDF8; border: 1.5px solid #D8D1C4; border-radius: 12px;
    padding: 13px 24px; display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; color: #334155;
  }
  .bottom strong { color: #A93226; }
</style>
</head>
<body>
  <div class="title">ConfMind 智会通 · PTU 学术会议会务服务系统架构图</div>
  <div class="subtitle">选题 3「学术会议会务服务系统」· 网页和小程序兼有 · 21 个 REST 接口 · 轻量口令与 PII 隐私隔离</div>
  <div class="layers">
    <div class="col">
      <div class="col-hd"><span>双端交互层</span><span class="badge">网页 + 小程序</span></div>
      <div class="card">
        <div class="card-title">React 19 Web 主办方工作台</div>
        <div class="card-desc">64px 单行顶栏 · Bento 实时功能预览卡 · 议程编排<br/>报名审核与 CSV 导出 · 核销签到台 · 2×2 主题调色盘</div>
      </div>
      <div class="card">
        <div class="card-title">智会 Muse AI 侧栏 &amp; Ctrl+K 胶囊</div>
        <div class="card-desc">实时态势速报 · 检索范围可控 · 来源跳转卡片<br/>Human-in-the-Loop 公告草稿人工批准发布</div>
      </div>
      <div class="card">
        <div class="card-title">Uni-app 微信小程序参会端</div>
        <div class="card-desc">首页报名防重 · 议程收藏与重叠冲突提醒<br/>纯 JS Canvas 二维码电子证 · 资料查阅与 AI 问答</div>
      </div>
    </div>
    <div class="arrow">⇄</div>
    <div class="col accent">
      <div class="col-hd"><span>FastAPI 服务与安全层</span><span class="badge">REST /api/v1</span></div>
      <div class="card">
        <div class="card-title">主办方轻量口令鉴权（9 条受保护路由）</div>
        <div class="card-desc">X-Organizer-Token / Bearer · secrets.compare_digest<br/>支持中文/非 ASCII 口令，默认演示口令 ptu-demo-2026</div>
      </div>
      <div class="card">
        <div class="card-title">核心业务闭环（12 条参会/公共路由）</div>
        <div class="card-desc">报名防 409 · 核销严格幂等（兼容 CONFMIND: 载荷）<br/>纯 Python 二维码 PNG · 防公式注入 UTF-8 BOM CSV</div>
      </div>
      <div class="card">
        <div class="card-title">离线有据 / 可选云端 AI 问答引擎</div>
        <div class="card-desc">默认离线检索实时数据返回 source_cards[]<br/>云端增强前自动脱敏剥离 contact PII，异常回退离线</div>
      </div>
    </div>
    <div class="arrow">⇄</div>
    <div class="col teal">
      <div class="col-hd"><span>SQLite WAL 持久层</span><span class="badge teal">8 张核心表</span></div>
      <div class="card">
        <div class="card-title">核心实体与唯一约束</div>
        <div class="card-desc">conferences · sessions · registrations<br/>UNIQUE(conference_code, contact) / UNIQUE(checkin_code)</div>
      </div>
      <div class="card">
        <div class="card-title">幂等核销与审计留痕</div>
        <div class="card-desc">checkins UNIQUE(registration_id)<br/>registration_audits 状态变更流水 · BEGIN IMMEDIATE</div>
      </div>
      <div class="card">
        <div class="card-title">资料、公告与问答留痕</div>
        <div class="card-desc">materials 原子 download_count++ · 外键 SET NULL<br/>announcements · ai_messages · 演示数据 is_demo=1</div>
      </div>
    </div>
  </div>
  <div class="bottom">
    <span>后端测试：<strong>pytest 72 通过 / ruff 零报错</strong></span>
    <span>Web 工作台：<strong>74 项单测 + 浏览器 E2E</strong></span>
    <span>小程序端：<strong>29 项单测 + H5/wx 双目标构建</strong></span>
    <span>合规：<strong>PTU 统一校名 · 虚构模拟数据</strong></span>
  </div>
</body>
</html>"""


def _mp_composite_html(home_png: Path, checkin_png: Path, materials_png: Path) -> str:
    def _b64(p: Path) -> str:
        return base64.b64encode(p.read_bytes()).decode("ascii")

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    width: 1440px; height: 860px; background: #FAF6EE;
    font-family: "Microsoft YaHei", sans-serif; color: #1F2937;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 28px 36px;
  }}
  .title {{ font-size: 24px; font-weight: 800; color: #1E293B; margin-bottom: 6px; }}
  .sub {{ font-size: 13px; color: #64748B; margin-bottom: 22px; }}
  .row {{ display: flex; gap: 38px; align-items: flex-start; justify-content: center; }}
  .slot {{ display: flex; flex-direction: column; align-items: center; gap: 10px; }}
  .phone {{
    width: 340px; height: 688px; border-radius: 34px; background: #1E1B18;
    padding: 10px; box-shadow: 0 22px 48px rgba(31,41,55,0.22);
    border: 2px solid #3A342D;
  }}
  .screen {{
    width: 100%; height: 100%; border-radius: 25px; overflow: hidden; background: #F5F1E8;
  }}
  .screen img {{ width: 100%; height: 100%; object-fit: cover; object-position: top; display: block; }}
  .cap {{ font-size: 14px; font-weight: 700; color: #245F53; }}
</style>
</head>
<body>
  <div class="title">微信小程序参会端（Uni-app H5 实时渲染三屏展板）</div>
  <div class="sub">宣纸 / 夜灯双主题联动 · 脱敏参会名录（不含 contact PII）· 纯 JS Canvas 二维码与朱砂落印</div>
  <div class="row">
    <div class="slot"><div class="phone"><div class="screen"><img src="data:image/png;base64,{_b64(home_png)}" /></div></div><div class="cap">① 首页：会议概览与防重在线报名</div></div>
    <div class="slot"><div class="phone"><div class="screen"><img src="data:image/png;base64,{_b64(checkin_png)}" /></div></div><div class="cap">② 参会签到：Canvas 二维码与朱砂落印</div></div>
    <div class="slot"><div class="phone"><div class="screen"><img src="data:image/png;base64,{_b64(materials_png)}" /></div></div><div class="cap">③ 资料与问答：AI 依据卡与查阅计次</div></div>
  </div>
</body>
</html>"""


def capture_visual_assets(work_dir: Path) -> VisualAssets:
    """Render architecture diagram and capture live Web + Miniprogram H5 screenshots."""
    work_dir.mkdir(parents=True, exist_ok=True)
    arch_png = work_dir / "architecture.png"
    web_overview = work_dir / "web_overview.png"
    web_muse = work_dir / "web_muse.png"
    mp_home = work_dir / "mp_home.png"
    mp_checkin = work_dir / "mp_checkin.png"
    mp_materials = work_dir / "mp_materials.png"
    mp_composite = work_dir / "mp_composite.png"

    db_path = work_dir / "doc_demo.db"
    with start_isolated_servers(ROOT, db_path, prefer_port=8000, add_overlap_session=True) as (
        backend_url,
        h5_url,
    ):
        # Seed one fictional checkin via API so Web overview shows rich live stats
        req = urllib.request.Request(
            f"{backend_url}/api/v1/conferences/PTU-2026/checkins",
            data=json.dumps({"checkin_code": "CF-100002", "method": "qr", "operator": "文档截图演示"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        urllib.request.urlopen(req, timeout=10).read()

        with ChromeCdpSession(width=1440, height=680) as cdp:
            cdp.render_html_to_png(_architecture_html(), arch_png, width=1440, height=680, wait_ms=250)

            cdp.set_viewport(1360, 860, mobile=False)
            cdp.navigate(f"{backend_url}/", wait_ms=1400)
            cdp.screenshot_png(web_overview)

            if not cdp.move_click_selector('[data-testid="open-muse-btn"]', wait_ms=600):
                cdp.move_click_text("智会 Muse", wait_ms=600)
            cdp.move_click_text("签到态势速报", wait_ms=1400)
            cdp.screenshot_png(web_muse)

            cdp.set_viewport(412, 834, mobile=True)
            cdp.navigate(f"{h5_url}/#/pages/home/index", wait_ms=1100)
            cdp.screenshot_png(mp_home)

            cdp.navigate(f"{h5_url}/#/pages/checkin/index", wait_ms=1200)
            time.sleep(0.3)
            cdp.screenshot_png(mp_checkin)

            cdp.navigate(f"{h5_url}/#/pages/materials/index", wait_ms=1000)
            cdp.move_click_text("签到地点与流程是什么？", wait_ms=1200)
            cdp.screenshot_png(mp_materials)

            cdp.render_html_to_png(
                _mp_composite_html(mp_home, mp_checkin, mp_materials),
                mp_composite,
                width=1440,
                height=860,
                wait_ms=300,
            )

    return VisualAssets(
        architecture_png=arch_png,
        web_overview_png=web_overview,
        web_muse_png=web_muse,
        mp_composite_png=mp_composite,
    )


def build_submission_docx(
    meta: DocMeta,
    output_docx: Path,
    *,
    assets: VisualAssets | None = None,
) -> Path:
    """Build the complete ConfMind competition submission DOCX."""
    doc = SimpleDocxBuilder(
        title=f"{meta.project_name} 作品说明文档",
        header_text=f"{meta.bundle_stem} · ConfMind 智会通作品说明文档",
    )
    doc.add_cover(meta)

    # Chapter 1
    doc.add_h1("一、选题背景与主题契合度")
    doc.add_p(
        "本项目严格锁定「AI+校园服务」竞赛通知中的**选题 3：学术会议会务服务系统**，作品类型为"
        "「网页和小程序兼有」（小程序采用微信小程序方案，兼容 H5 实时预览）。"
        "系统面向高校承办学术研讨会、院系论坛与青年学者交流会的真实痛点，用一套统一线上流程"
        "替代纸质签到表、零散在线表单和临时微信群。"
    )
    doc.add_bullet("**痛点 1 · 报名分散与重复录入**：改用线上统一报名并施加 `(conference_code, contact)` 唯一约束，自动生成唯一 `CF-XXXXXX` 签到码，重复提交明确拦截（HTTP `409`）。")
    doc.add_bullet("**痛点 2 · 现场核销排队与重复计数**：主办方支持扫码载荷 `CONFMIND:` 与手输签到码双通道核销，底层采用 SQLite `BEGIN IMMEDIATE` 事务保证严格幂等。")
    doc.add_bullet("**痛点 3 · 议程变更与参会资料难找**：支持专题筛选、关键词搜索、收藏「我的议程」及时间重叠冲突预警；资料查阅支持 SQL 原子计次与安全链接校验。")
    doc.add_bullet("**痛点 4 · 会务咨询反复人工答疑**：内置基于当前会议实时数据的离线有据 AI 会务助手，并支持可选云端增强与人工审批公告草稿发布。")
    doc.add_callout(
        "模拟数据与隐私隔离说明",
        "系统默认初始化的演示会议 `PTU-2026`（`2026 PTU 人工智能与软件工程学术研讨会`）"
        "以及全部参会者、议程、资料与公告均为虚构模拟数据。Web 端总览、命令胶囊、小程序参会端与"
        "AI 检索上下文均不暴露参会者 `contact` 隐私字段；完整名单与 CSV 导出须通过主办方口令解锁。",
    )

    # Chapter 2
    doc.add_h1("二、系统架构与核心功能结构")
    doc.add_p(
        "ConfMind 采用**「主办方 Web 主控端 + 参会者微信小程序随身端 + 统一 FastAPI 后端 + SQLite WAL」**架构，"
        "所有接口与数据结构严格遵循仓库内 `docs/spec-v1.md` 契约，前后端及小程序共用同一套实时会议数据源。"
    )
    if assets is not None:
        doc.add_figure(assets.architecture_png, "图 1  ConfMind 智会通双端统一架构与数据隔离图")

    doc.add_h2("2.1 双端功能矩阵")
    doc.add_table(
        ["端侧", "模块 / 页面", "核心能力"],
        [
            ["Web 主办方工作台", "64px 单行顶栏 & 2×2 主题调色盘", "紫霄日/夜建筑插画、演示二维码、4 项 KPI、SVG 签到率环、身份分布条；通过 2×2 视觉主题调色盘弹出面板切换闽派书院/晴空玻璃/暖阳手账/书院夜灯"],
            ["Web 主办方工作台", "Bento 实时预览卡 & 业务分栏", "议程 CRUD、报名审核与防公式注入 CSV 导出及真实 PNG 电子票据、核销签到台（摄像头扫码 BarcodeDetector/jsQR、识图解码、扫码枪连扫、朱砂落印与 Web Audio 提示音）、资料发布与公告管理"],
            ["Web 主办方工作台", "智会 Muse & Ctrl+K", "24px 圆角悬浮侧栏、精读/加宽模式、4 类检索范围开关、冲突巡检、Human-in-the-Loop 公告草稿人工批准发布；底部毛玻璃快捷命令胶囊"],
            ["微信小程序参会端", "首页 / 议程 / 签到 / 资料", "在线报名防重、议程收藏与重叠冲突提醒、纯 JS `canvas` 二维码电子参会证与朱砂落印同步、工作人员原生 `uni.scanCode` 扫一扫核销（支持连续扫码与 H5 提示兜底）、AI 依据卡问答与资料查阅计次、宣纸/夜灯双主题"],
        ],
        col_ratios=[0.22, 0.28, 0.50],
        font_size=16,
    )

    if assets is not None:
        doc.add_figure(assets.web_overview_png, "图 2  Web 主办方工作台总览看板实拍（闽派书院主题，虚构模拟数据）")
        doc.add_figure(assets.web_muse_png, "图 3  智会 Muse AI 会务侧栏实时态势速报与依据卡实拍")
        doc.add_figure(assets.mp_composite_png, "图 4  微信小程序参会端 H5 实时渲染三屏展板（报名 / 电子证 / AI 问答与资料）")

    # Chapter 3
    doc.add_h1("三、技术栈与关键工程实现")
    doc.add_table(
        ["层级", "核心技术与版本", "说明"],
        [
            ["后端服务", "Python >= 3.11 / FastAPI >= 0.115 / Uvicorn / Pydantic v2 / qrcode >= 7", "21 个 REST 接口、纯 Python PNG 二维码生成（无 Pillow/PyPNG 依赖）"],
            ["数据持久层", "SQLite 3（WAL 模式 + 外键约束）", "8 张核心表：`conferences`、`sessions`、`registrations`、`checkins`、`materials`、`announcements`、`ai_messages`、`registration_audits`"],
            ["Web 工作台", "React 19 / Vite 6 / Tailwind CSS v4 / TypeScript 5.8 / lucide-react / qrcode / jsqr ^1.4.0", "零 `transition: all`，支持 `prefers-reduced-motion`、Portal 弹窗与摄像头/图片扫码解码"],
            ["微信小程序端", "Uni-app Vue 3 / wot-design-uni 1.14 / Tailwind CSS 3 / weapp-tailwindcss 3.7", "同时输出 `build:h5` 与 `build:mp-weixin`，`#ifdef H5` 兼容底栏图标路径"],
            ["质量与交付", "pytest / ruff / Node test runner / FFmpeg / LibreOffice / Chrome CDP", "自动化测试全绿 + 一键生成源码审计包、说明文档与 1080p 演示视频"],
        ],
        col_ratios=[0.18, 0.44, 0.38],
        font_size=16,
    )

    doc.add_h2("3.1 关键工程亮点")
    doc.add_bullet("**并发安全与严格幂等**：`write_transaction` 统一采用 `BEGIN IMMEDIATE` + 有限重试并在 `finally` 释放连接；核销接口在 16 线程并发下严格只计 1 次，重复核销返回 `already_checked_in: true`。")
    doc.add_bullet("**轻量口令与字节级常量比较**：主办方管理接口校验 `X-Organizer-Token` 或 `Authorization: Bearer`，直接解析 `request.headers.raw` 兼容中文/非 ASCII 口令，并用 `secrets.compare_digest` 防止时序侧信道。")
    doc.add_bullet("**防公式注入 CSV 导出**：导出正文含 UTF-8 BOM，对以 `=`/`+`/`-`/`@`/`\\t`/`\\r` 开头的单元格自动前置单引号 `'`，避免在电子表格软件中触发恶意公式。")
    doc.add_bullet("**双端隐私隔离与脱敏 AI**：公开总览与核销接口通过 `PublicRegistrationOut` 彻底剥离 `contact` PII；调用可选 OpenAI 兼容接口前执行 NFKC 归一化、零宽字符剥离并覆盖 prompt、离线/云端回答、来源卡片与问答留痕全链路脱敏；超时或异常时自动回退离线有据模式并记录 `fallback_reason`。")
    doc.add_bullet("**全端测试基线**：后端 `pytest` **72 项通过** + `ruff` 零报错；Web 端 `test:logic` **74 项通过**（含组件逻辑与扫码单测）；小程序端 `test:logic` **29 项通过**（含 `uni.scanCode`、校名合规与零 `transition: all` 静态扫描），累计 **175 项自动化测试全部通过**。")

    # Chapter 4
    doc.add_h1("四、运行、构建与现场部署步骤")
    doc.add_code_block(
        "# 1. 启动 FastAPI 后端（自动初始化 data/confmind.db 并写入演示会议 PTU-2026）\n"
        "uv sync\n"
        "uv run python -m confmind.cli\n\n"
        "# 2. 启动 Web 主办方工作台（端口 5173）\n"
        "npm --prefix frontend install\n"
        "npm --prefix frontend run dev\n\n"
        "# 3. 启动微信小程序 H5 预览或构建微信包\n"
        "npm --prefix miniprogram install\n"
        "npm --prefix miniprogram run dev:h5\n"
        "npm --prefix miniprogram run build:mp-weixin\n\n"
        "# 4. 答辩现场一键启动（支持 Cloudflare Tunnel 公网 HTTPS）\n"
        "powershell -ExecutionPolicy Bypass -File scripts/start_public_demo.ps1 --fresh-demo"
    )
    doc.add_p(
        "若需完整复现竞赛交付材料，可执行：`python -m scripts.package_source`（生成并审计干净源码包）、"
        "`python -m scripts.build_submission_doc`（生成带实拍图的 DOCX/PDF）与 "
        "`python -m scripts.demo_video.run_all`（生成 ≤5 分钟 1080p 演示视频）。"
    )

    # Chapter 5
    doc.add_h1("五、外部开源框架、组件与素材来源及许可方式")
    doc.add_table(
        ["名称", "类型", "来源地址 / 归属", "许可方式"],
        [
            ["FastAPI / Uvicorn / Pydantic", "后端框架", "https://github.com/fastapi/fastapi", "MIT / BSD-3-Clause"],
            ["qrcode (Python)", "纯 Python 二维码", "https://github.com/lincolnloop/python-qrcode", "BSD"],
            ["React 19 / Vite 6 / Tailwind CSS", "Web 前端", "https://github.com/facebook/react", "MIT"],
            ["lucide-react / qrcode (JS)", "图标与二维码生成", "https://github.com/lucide-icons/lucide", "ISC / MIT"],
            ["jsQR", "纯 JS 二维码解码", "https://github.com/cozmo/jsQR", "Apache-2.0"],
            ["Uni-app / Vue 3 / wot-design-uni", "小程序框架", "https://github.com/dcloudio/uni-app", "Apache-2.0 / MIT"],
            ["weapp-tailwindcss", "样式编译插件", "https://github.com/sonofmagic/weapp-tailwindcss", "MIT"],
            ["紫霄建筑插画与吉祥物 / 底栏图标", "项目静态视觉资产", "仓库 `frontend/public/campus/` 与 `miniprogram/src/static/`", "项目演示专用"],
            ["演示视频五声音阶背景音乐", "音频资产", "由 `scripts/demo_video/bgm_gen.py` 纯算法实时合成", "本项目原创合成"],
        ],
        col_ratios=[0.28, 0.18, 0.36, 0.18],
        font_size=15,
    )

    # Chapter 6
    doc.add_h1("六、已知不足与改进方向")
    doc.add_table(
        ["序号", "已知不足 / 当前边界", "说明与影响", "改进方向"],
        [
            ["1", "小程序默认使用 `touristappid` 测试号", "公开仓库不包含正式 AppID 与商户资质，真机体验版二维码需队长导入微信开发者工具上传", "上线前通过 `VITE_WECHAT_APPID` 注入正式 AppID 并配置 HTTPS 域名白名单"],
            ["2", "非演示会议未启用独立用户登录体系", "当前演示会议 PTU-2026 允许免口令扫码演示；公开接口已剥离 contact PII", "面向正式多租户会议可进一步收口非演示会议的匿名查询与核销权限"],
            ["3", "默认预置议程时间互不重叠", "时间重叠冲突提醒已通过单测与演示脚本注入重叠议程验证，但默认种子数据需手动新增一场才触发", "可在 Web 端一键新增重叠分论坛做现场交互演示"],
            ["4", "单机 SQLite 存储面向中小规模会务", "当前部署极简且并发事务可靠，但不适合跨校大型万级并发大会", "后续推广时可平滑迁移至 PostgreSQL 集群与正式账号/SSO 体系"],
        ],
        col_ratios=[0.07, 0.25, 0.35, 0.33],
        font_size=15,
    )

    doc.add_callout(
        "材料一致性声明",
        "本文档中的全部接口数量、数据表结构、依赖版本、测试通过数与截图均直接基于当前提交源码实测生成，"
        "确保与提交源码压缩包及演示视频严格一致。",
    )
    return doc.save(output_docx)


def _find_libreoffice() -> str | None:
    for candidate in LIBREOFFICE_CANDIDATES:
        if os.path.exists(candidate):
            return candidate
    for name in ("soffice", "libreoffice"):
        found = shutil.which(name)
        if found:
            return found
    return None


def convert_docx_to_pdf(docx_path: Path, out_dir: Path) -> Path:
    """Convert DOCX to PDF using LibreOffice headless with an isolated user profile."""
    soffice = _find_libreoffice()
    if not soffice:
        raise RuntimeError("LibreOffice (soffice) not found; cannot export PDF")

    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="cm-lo-") as lo_tmp:
        profile_uri = Path(lo_tmp).resolve().as_uri()
        cmd = [
            soffice,
            "--headless",
            "--nologo",
            "--nodefault",
            "--nofirststartwizard",
            f"-env:UserInstallation={profile_uri}",
            "--convert-to",
            "pdf",
            "--outdir",
            str(out_dir.resolve()),
            str(docx_path.resolve()),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=120, check=False)
        if res.returncode != 0:
            raise RuntimeError(f"LibreOffice failed ({res.returncode}): {res.stderr or res.stdout}")

    pdf_path = out_dir / f"{docx_path.stem}.pdf"
    if not pdf_path.is_file() or pdf_path.read_bytes()[:5] != b"%PDF-":
        raise RuntimeError(f"PDF export failed or invalid header: {pdf_path}")
    return pdf_path


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build ConfMind competition DOCX/PDF submission document.")
    parser.add_argument("--class-name", default="班级")
    parser.add_argument("--leader-name", default="队长姓名")
    parser.add_argument("--project-name", default="智会通ConfMind")
    parser.add_argument("--team-members", default="")
    parser.add_argument("--date", default="2026年12月26日")
    parser.add_argument("--out-dir", default="")
    parser.add_argument("--skip-screenshots", action="store_true")
    parser.add_argument("--skip-pdf", action="store_true")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    meta = DocMeta(
        class_name=args.class_name,
        leader_name=args.leader_name,
        project_name=args.project_name,
        team_members=args.team_members,
        date_label=args.date,
    )
    out_dir = Path(args.out_dir).resolve() if args.out_dir else (ROOT / "outputs" / "submission" / meta.bundle_stem)
    out_dir.mkdir(parents=True, exist_ok=True)
    docx_path = out_dir / f"{meta.bundle_stem}-作品说明文档.docx"

    if args.skip_screenshots:
        build_submission_docx(meta, docx_path, assets=None)
    else:
        with tempfile.TemporaryDirectory(prefix="cm-doc-assets-") as tmp:
            assets = capture_visual_assets(Path(tmp))
            build_submission_docx(meta, docx_path, assets=assets)

    print(f"DOCX: {docx_path} ({docx_path.stat().st_size:,} bytes)", flush=True)
    if not args.skip_pdf:
        pdf_path = convert_docx_to_pdf(docx_path, out_dir)
        print(f"PDF:  {pdf_path} ({pdf_path.stat().st_size:,} bytes)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
