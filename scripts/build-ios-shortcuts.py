#!/usr/bin/env python3
"""Generate and sign Apple Shortcuts (.shortcut) for Paste2File iOS."""

import os
import plistlib
import subprocess
import uuid

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT_DIR, "mobile", "ios-shortcut")
os.makedirs(OUT_DIR, exist_ok=True)


def uid() -> str:
    return str(uuid.uuid4()).upper()


def token_str(template: str, refs: dict) -> dict:
    """Build a WFTextTokenString dictionary.

    template uses placeholders like {{KEY}}; refs maps KEY -> attachment dict.
    """
    out = ""
    attachments = {}
    idx = 0
    while idx < len(template):
        start = template.find("{{", idx)
        if start == -1:
            out += template[idx:]
            break
        out += template[idx:start]
        end = template.find("}}", start + 2)
        if end == -1:
            out += template[start:]
            break
        key = template[start + 2:end]
        pos = len(out)
        out += "\uFFFC"
        attachments[f"{{{pos}, 1}}"] = refs[key]
        idx = end + 2
    return {
        "Value": {
            "attachmentsByRange": attachments,
            "string": out,
        },
        "WFSerializationType": "WFTextTokenString",
    }


def action_output_var(output_uuid: str, output_name: str) -> dict:
    return {
        "Value": {
            "OutputName": output_name,
            "OutputUUID": output_uuid,
            "Type": "ActionOutput",
        },
        "WFSerializationType": "WFTextTokenAttachment",
    }


def action_output_inline(output_uuid: str, output_name: str) -> dict:
    return {
        "OutputName": output_name,
        "OutputUUID": output_uuid,
        "Type": "ActionOutput",
    }


def build_pdf_shortcut_plist() -> dict:
    u_clip = uid()
    u_esc_amp = uid()
    u_esc_lt = uid()
    u_esc_gt = uid()
    u_date_full = uid()
    u_date_stamp = uid()
    u_html = uid()
    u_rich = uid()
    u_pdf = uid()
    u_named = uid()
    g_if = uid()

    html_template = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<style>
  body {
    font-family: -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif;
    margin: 28px 26px;
    color: #1f2937;
    font-size: 16px;
    line-height: 1.8;
    background: #ffffff;
  }
  .header {
    background: #f3fbf7;
    border: 1px solid #ccebd9;
    border-radius: 12px;
    padding: 14px 18px;
    margin-bottom: 18px;
  }
  .badge {
    display: inline-block;
    background: #dcfce7;
    color: #067a3c;
    font-size: 12px;
    font-weight: 600;
    padding: 2px 10px;
    border-radius: 999px;
    margin-bottom: 6px;
  }
  .meta {
    font-size: 12px;
    color: #64748b;
  }
  .content {
    white-space: pre-wrap;
    word-break: break-word;
  }
</style>
</head>
<body>
  <div class="header">
    <div class="badge">Paste2File 长文阅读</div>
    <div class="meta">生成时间：{{DATE_FULL}}</div>
  </div>
  <div class="content">{{ESCAPED_TEXT}}</div>
</body>
</html>"""

    actions = [
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.getclipboard",
            "WFWorkflowActionParameters": {"UUID": u_clip},
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFCondition": 100,  # Has Any Value
                "WFControlFlowMode": 0,
                "WFInput": {
                    "Type": "Variable",
                    "Variable": action_output_var(u_clip, "剪贴板"),
                },
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.text.replace",
            "WFWorkflowActionParameters": {
                "UUID": u_esc_amp,
                "WFInput": token_str("{{CLIP}}", {"CLIP": action_output_inline(u_clip, "剪贴板")}),
                "WFReplaceTextFind": "&",
                "WFReplaceTextReplace": "&amp;",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.text.replace",
            "WFWorkflowActionParameters": {
                "UUID": u_esc_lt,
                "WFInput": token_str("{{PREV}}", {"PREV": action_output_inline(u_esc_amp, "更新后的文本")}),
                "WFReplaceTextFind": "<",
                "WFReplaceTextReplace": "&lt;",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.text.replace",
            "WFWorkflowActionParameters": {
                "UUID": u_esc_gt,
                "WFInput": token_str("{{PREV}}", {"PREV": action_output_inline(u_esc_lt, "更新后的文本")}),
                "WFReplaceTextFind": ">",
                "WFReplaceTextReplace": "&gt;",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.format.date",
            "WFWorkflowActionParameters": {
                "UUID": u_date_full,
                "WFDateFormat": "yyyy-MM-dd HH:mm",
                "WFDateFormatStyle": "Custom",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.format.date",
            "WFWorkflowActionParameters": {
                "UUID": u_date_stamp,
                "WFDateFormat": "MMdd_HHmm",
                "WFDateFormatStyle": "Custom",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.gettext",
            "WFWorkflowActionParameters": {
                "UUID": u_html,
                "WFTextActionText": token_str(
                    html_template,
                    {
                        "DATE_FULL": action_output_inline(u_date_full, "格式化日期"),
                        "ESCAPED_TEXT": action_output_inline(u_esc_gt, "更新后的文本"),
                    },
                ),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.getrichtextfromhtml",
            "WFWorkflowActionParameters": {
                "UUID": u_rich,
                "WFHTML": action_output_var(u_html, "文本"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.makepdf",
            "WFWorkflowActionParameters": {
                "UUID": u_pdf,
                "WFInput": action_output_var(u_rich, "来自HTML的多信息文本"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.setitemname",
            "WFWorkflowActionParameters": {
                "UUID": u_named,
                "WFInput": action_output_var(u_pdf, "PDF"),
                "WFName": token_str(
                    "长文对话_{{STAMP}}",
                    {"STAMP": action_output_inline(u_date_stamp, "格式化日期")},
                ),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.share",
            "WFWorkflowActionParameters": {
                "WFInput": action_output_var(u_named, "重新命名的项目"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFControlFlowMode": 1,
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
            "WFWorkflowActionParameters": {
                "WFNotificationActionTitle": "Paste2File：剪贴板里没有文字",
                "WFNotificationActionBody": "请先复制一段大段对话或文章，再轻点背面触发。",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFControlFlowMode": 2,
            },
        },
    ]

    return {
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowClientVersion": "2302.0.4",
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 4292093695,
            "WFWorkflowIconGlyphNumber": 59722,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFRichTextContentItem"],
        "WFWorkflowTypes": ["NCWidget", "WatchKit"],
        "WFWorkflowActions": actions,
    }


def build_txt_shortcut_plist() -> dict:
    u_clip = uid()
    u_date_stamp = uid()
    u_named = uid()
    g_if = uid()

    actions = [
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.getclipboard",
            "WFWorkflowActionParameters": {"UUID": u_clip},
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFCondition": 100,
                "WFControlFlowMode": 0,
                "WFInput": {
                    "Type": "Variable",
                    "Variable": action_output_var(u_clip, "剪贴板"),
                },
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.format.date",
            "WFWorkflowActionParameters": {
                "UUID": u_date_stamp,
                "WFDateFormat": "MMdd_HHmm",
                "WFDateFormatStyle": "Custom",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.setitemname",
            "WFWorkflowActionParameters": {
                "UUID": u_named,
                "WFDontIncludeFileExtension": True,
                "WFInput": action_output_var(u_clip, "剪贴板"),
                "WFName": token_str(
                    "长文对话_{{STAMP}}.txt",
                    {"STAMP": action_output_inline(u_date_stamp, "格式化日期")},
                ),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.share",
            "WFWorkflowActionParameters": {
                "WFInput": action_output_var(u_named, "重新命名的项目"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFControlFlowMode": 1,
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
            "WFWorkflowActionParameters": {
                "WFNotificationActionTitle": "Paste2File：剪贴板里没有文字",
                "WFNotificationActionBody": "请先复制一段大段对话或文章，再触发快捷指令。",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFControlFlowMode": 2,
            },
        },
    ]

    return {
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowClientVersion": "2302.0.4",
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 4292093695,
            "WFWorkflowIconGlyphNumber": 59722,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem"],
        "WFWorkflowTypes": ["NCWidget", "WatchKit"],
        "WFWorkflowActions": actions,
    }


def build_rich_pdf_shortcut_plist() -> dict:
    """Direct native Apple Make PDF shortcut: preserves rich HTML tables, styled notes & images."""
    u_clip = uid()
    u_date_stamp = uid()
    u_pdf = uid()
    u_named = uid()
    g_if = uid()

    actions = [
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.getclipboard",
            "WFWorkflowActionParameters": {"UUID": u_clip},
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFCondition": 100,
                "WFControlFlowMode": 0,
                "WFInput": {
                    "Type": "Variable",
                    "Variable": action_output_var(u_clip, "剪贴板"),
                },
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.makepdf",
            "WFWorkflowActionParameters": {
                "UUID": u_pdf,
                "WFInput": action_output_var(u_clip, "剪贴板"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.format.date",
            "WFWorkflowActionParameters": {
                "UUID": u_date_stamp,
                "WFDateFormat": "MMdd_HHmm",
                "WFDateFormatStyle": "Custom",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.setitemname",
            "WFWorkflowActionParameters": {
                "UUID": u_named,
                "WFInput": action_output_var(u_pdf, "PDF"),
                "WFName": token_str(
                    "图文表格_{{STAMP}}",
                    {"STAMP": action_output_inline(u_date_stamp, "格式化日期")},
                ),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.share",
            "WFWorkflowActionParameters": {
                "WFInput": action_output_var(u_named, "重新命名的项目"),
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFControlFlowMode": 1,
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
            "WFWorkflowActionParameters": {
                "WFNotificationActionTitle": "Paste2File：剪贴板为空",
                "WFNotificationActionBody": "请先复制网页表格、图文内容或截图，再轻点背面触发。",
            },
        },
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.conditional",
            "WFWorkflowActionParameters": {
                "GroupingIdentifier": g_if,
                "WFControlFlowMode": 2,
            },
        },
    ]

    return {
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowClientVersion": "2302.0.4",
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 4292093695,
            "WFWorkflowIconGlyphNumber": 59722,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": [
            "WFRichTextContentItem",
            "WFImageContentItem",
            "WFStringContentItem",
        ],
        "WFWorkflowTypes": ["NCWidget", "WatchKit"],
        "WFWorkflowActions": actions,
    }


def write_and_sign(plist_data: dict, name: str):
    unsigned_path = os.path.join(OUT_DIR, f"{name}.unsigned.shortcut")
    signed_path = os.path.join(OUT_DIR, f"{name}.shortcut")
    with open(unsigned_path, "wb") as f:
        plistlib.dump(plist_data, f, fmt=plistlib.FMT_BINARY)
    subprocess.run(
        ["shortcuts", "sign", "--mode", "anyone", "--input", unsigned_path, "--output", signed_path],
        check=True,
    )
    os.remove(unsigned_path)
    print(f"Signed Apple Shortcut: {signed_path} ({os.path.getsize(signed_path)} bytes)")


if __name__ == "__main__":
    write_and_sign(build_pdf_shortcut_plist(), "Paste2File-PDF")
    write_and_sign(build_rich_pdf_shortcut_plist(), "Paste2File-RichPDF")
    write_and_sign(build_txt_shortcut_plist(), "Paste2File-TXT")
