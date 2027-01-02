#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Deterministic Ad Creative Compositor for gg-tj Offline Product Ad Automation.
- Synthesizes 3 independent aspect-ratio finished static ad images:
  * 4:5  (1080x1350) - Editorial split-card layout
  * 1:1  (1080x1080) - Studio spotlight layout
  * 9:16 (1080x1920) - Stories/Reels vertical safe-zone poster
- Synthesizes 9:16 (1080x1920) finished .mp4 video + 9:16 cover PNG:
  * First 2 seconds guaranteed crystal-clear product full view ("前 2 秒看清产品是什么")
  * Burned-in Traditional Chinese subtitles, hook text layer, price pill, official Brand LOGO
  * Mixes Taiwan Traditional Chinese TTS audio track (or gentle studio ambient tone fallback)
  * Extracts 0.5s / 1.5s / 3.5s keyframes for 4-item VLM inspection
"""

import json
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

FONT_CANDIDATES_BOLD = [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJKtc-Bold.otf",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]

FONT_CANDIDATES_REG = [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJKtc-Regular.otf",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]


def load_font(size, bold=True):
    candidates = FONT_CANDIDATES_BOLD if bold else FONT_CANDIDATES_REG
    for path in candidates:
        if os.path.exists(path):
            try:
                # TTC index 2 or 3 in NotoSansCJK is TC (Traditional Chinese), fallback index 0
                for idx in (2, 0):
                    try:
                        return ImageFont.truetype(path, size=size, index=idx)
                    except Exception:
                        continue
            except Exception:
                continue
    return ImageFont.load_default()


def wrap_cjk_text(draw, text, font, max_width, max_lines=2):
    text = (text or "").strip()
    if not text:
        return []
    lines = []
    cur = ""
    for ch in text:
        if ch == "\n":
            if cur:
                lines.append(cur)
                cur = ""
            if len(lines) >= max_lines:
                break
            continue
        test = cur + ch
        bbox = draw.textbbox((0, 0), test, font=font)
        w = bbox[2] - bbox[0]
        if w <= max_width or not cur:
            cur = test
        else:
            lines.append(cur)
            cur = ch
            if len(lines) >= max_lines:
                break
    if cur and len(lines) < max_lines:
        lines.append(cur)
    elif cur and lines:
        last = lines[-1]
        if len(last) > 1:
            lines[-1] = last[:-1] + "…"
    return lines


def make_gradient(width, height, top_rgb, bot_rgb):
    base = Image.new("RGB", (width, height), top_rgb)
    top = Image.new("RGB", (width, height), top_rgb)
    bot = Image.new("RGB", (width, height), bot_rgb)
    mask = Image.new("L", (width, height))
    mask_data = []
    for y in range(height):
        val = int(255 * (y / max(1, height - 1)))
        mask_data.extend([val] * width)
    mask.putdata(mask_data)
    base.paste(bot, (0, 0), mask)
    return base


def open_rgb_or_rgba(path):
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    return im


def place_product_card(canvas, prod_img, box, radius=28, shadow=True):
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    if shadow:
        sh = Image.new("RGBA", (bw + 32, bh + 32), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.rounded_rectangle((16, 20, bw + 16, bh + 20), radius=radius, fill=(18, 24, 34, 58))
        sh = sh.filter(ImageFilter.GaussianBlur(12))
        canvas.paste(sh, (x1 - 16, y1 - 12), sh)

    fitted = ImageOps.fit(prod_img.convert("RGB"), (bw, bh), method=Image.Resampling.LANCZOS)
    mask = Image.new("L", (bw, bh), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0, 0, bw, bh), radius=radius, fill=255)
    canvas.paste(fitted, (x1, y1), mask)


def draw_brand_logo(canvas, logo_path, brand_name, x, y, height=54, dark_pill=True):
    draw = ImageDraw.Draw(canvas, "RGBA")
    f_brand = load_font(int(height * 0.44), bold=True)
    logo_im = None
    lw = 0
    if logo_path and os.path.exists(logo_path):
        try:
            raw = Image.open(logo_path).convert("RGBA")
            lh = int(height * 0.68)
            lw = max(1, int(raw.width * (lh / max(1, raw.height))))
            logo_im = raw.resize((lw, lh), Image.Resampling.LANCZOS)
        except Exception:
            logo_im = None
            lw = 0

    label = (brand_name or "逛逛精選").strip()
    tb = draw.textbbox((0, 0), label, font=f_brand)
    tw = tb[2] - tb[0]
    pad_x = 18
    gap = 10 if logo_im else 0
    pill_w = pad_x * 2 + lw + gap + tw
    pill_bg = (20, 27, 36, 218) if dark_pill else (255, 255, 255, 236)
    txt_col = (255, 255, 255, 255) if dark_pill else (20, 27, 36, 255)
    border_col = (255, 255, 255, 65) if dark_pill else (20, 27, 36, 35)

    draw.rounded_rectangle((x, y, x + pill_w, y + height), radius=height // 2, fill=pill_bg, outline=border_col, width=2)
    cx = x + pad_x
    if logo_im:
        ly = y + (height - logo_im.height) // 2
        canvas.paste(logo_im, (cx, ly), logo_im)
        cx += lw + gap
    ty = y + (height - (tb[3] - tb[1])) // 2 - tb[1]
    draw.text((cx, ty), label, font=f_brand, fill=txt_col)
    return pill_w


def compose_4x5(prod_img, bg_img, meta, out_path):
    """4:5 (1080x1350) - Independent Composition 1: Editorial Split Showcase Card"""
    W, H = 1080, 1350
    if bg_img is not None:
        canvas = ImageOps.fit(bg_img.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS).convert("RGBA")
    else:
        bg = make_gradient(W, H, (246, 243, 238), (231, 225, 216))
        blurred = ImageOps.fit(prod_img.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(38))
        bg = Image.blend(bg, blurred, 0.22)
        canvas = bg.convert("RGBA")
        place_product_card(canvas, prod_img, (64, 128, W - 64, 938), radius=34, shadow=True)

    draw = ImageDraw.Draw(canvas, "RGBA")
    draw_brand_logo(canvas, meta.get("logoPath"), meta.get("brandLabel"), 64, 46, height=56, dark_pill=True)

    # Top-right tag
    tag_txt = meta.get("badgeText") or "門市嚴選 · 現貨直發"
    f_tag = load_font(24, bold=True)
    tb = draw.textbbox((0, 0), tag_txt, font=f_tag)
    tw = tb[2] - tb[0] + 36
    draw.rounded_rectangle((W - 64 - tw, 48, W - 64, 100), radius=26, fill=(180, 83, 9, 235))
    draw.text((W - 64 - tw + 18, 60 - tb[1] // 2), tag_txt, font=f_tag, fill=(255, 255, 255, 255))

    # Bottom typography card (independent 4:5 editorial footer)
    draw.rounded_rectangle((48, 966, W - 48, H - 44), radius=30, fill=(22, 29, 39, 238))
    f_head = load_font(44, bold=True)
    f_sub = load_font(27, bold=False)
    f_price = load_font(42, bold=True)
    f_cta = load_font(28, bold=True)

    headline = meta.get("headline") or meta.get("titleZhTw") or "人氣精選必入單品"
    h_lines = wrap_cjk_text(draw, headline, f_head, W - 180, max_lines=2)
    cy = 1000
    for ln in h_lines:
        draw.text((86, cy), ln, font=f_head, fill=(255, 255, 255, 255))
        cy += 56

    pts = meta.get("sellingPoints") or []
    pt_line = " · ".join([p for p in pts[:3] if p])[:34]
    if pt_line:
        draw.text((86, cy + 6), pt_line, font=f_sub, fill=(205, 214, 226, 255))

    # Price + CTA bar at bottom
    price_val = int(round(float(meta.get("sellPrice") or 0)))
    price_str = f"NT${price_val:,}" if price_val > 0 else "限時優惠"
    draw.text((86, H - 134), price_str, font=f_price, fill=(251, 191, 36, 255))

    cta_txt = f"{meta.get('cta') or '立即選購'}  →"
    cb = draw.textbbox((0, 0), cta_txt, font=f_cta)
    cw = cb[2] - cb[0] + 56
    draw.rounded_rectangle((W - 86 - cw, H - 140, W - 86, H - 74), radius=33, fill=(13, 148, 136, 255))
    draw.text((W - 86 - cw + 28, H - 123 - cb[1] // 2), cta_txt, font=f_cta, fill=(255, 255, 255, 255))

    final = canvas.convert("RGB")
    final.save(out_path, format="JPEG", quality=93, subsampling=0)
    with Image.open(out_path) as check_im:
        real_w, real_h = check_im.size
    return {"width": int(real_w), "height": int(real_h), "path": out_path}


def compose_1x1(prod_img, bg_img, meta, out_path):
    """1:1 (1080x1080) - Independent Composition 2: Studio Spotlight Square Layout"""
    W, H = 1080, 1080
    if bg_img is not None:
        canvas = ImageOps.fit(bg_img.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS).convert("RGBA")
    else:
        bg = make_gradient(W, H, (240, 245, 246), (221, 232, 234))
        canvas = bg.convert("RGBA")
        place_product_card(canvas, prod_img, (92, 118, W - 92, 792), radius=32, shadow=True)

    draw = ImageDraw.Draw(canvas, "RGBA")
    draw_brand_logo(canvas, meta.get("logoPath"), meta.get("brandLabel"), 52, 38, height=52, dark_pill=False)

    # Floating price badge top-right
    price_val = int(round(float(meta.get("sellPrice") or 0)))
    if price_val > 0:
        p_txt = f"NT${price_val:,}"
        f_p = load_font(34, bold=True)
        pb = draw.textbbox((0, 0), p_txt, font=f_p)
        pw = pb[2] - pb[0] + 44
        draw.rounded_rectangle((W - 52 - pw, 36, W - 52, 96), radius=30, fill=(185, 28, 28, 242))
        draw.text((W - 52 - pw + 22, 48 - pb[1] // 2), p_txt, font=f_p, fill=(255, 255, 255, 255))

    # Clean floating bottom banner
    draw.rounded_rectangle((52, 818, W - 52, H - 42), radius=26, fill=(255, 255, 255, 244), outline=(23, 32, 43, 28), width=2)
    f_head = load_font(40, bold=True)
    f_sub = load_font(25, bold=False)
    f_cta = load_font(26, bold=True)

    headline = meta.get("headline") or meta.get("titleZhTw") or "質感實拍 · 限時特惠"
    h_lines = wrap_cjk_text(draw, headline, f_head, W - 360, max_lines=2)
    cy = 844
    for ln in h_lines:
        draw.text((84, cy), ln, font=f_head, fill=(23, 32, 43, 255))
        cy += 50

    pts = meta.get("sellingPoints") or []
    if pts:
        draw.text((84, min(978, cy + 4)), str(pts[0])[:24], font=f_sub, fill=(74, 87, 104, 255))

    cta_txt = meta.get("cta") or "立即選購"
    cb = draw.textbbox((0, 0), cta_txt, font=f_cta)
    cw = cb[2] - cb[0] + 48
    draw.rounded_rectangle((W - 84 - cw, 892, W - 84, 956), radius=32, fill=(23, 32, 43, 255))
    draw.text((W - 84 - cw + 24, 910 - cb[1] // 2), cta_txt, font=f_cta, fill=(255, 255, 255, 255))

    final = canvas.convert("RGB")
    final.save(out_path, format="JPEG", quality=93, subsampling=0)
    with Image.open(out_path) as check_im:
        real_w, real_h = check_im.size
    return {"width": int(real_w), "height": int(real_h), "path": out_path}


def compose_9x16(prod_img, bg_img, meta, out_path, is_video_cover=False):
    """9:16 (1080x1920) - Independent Composition 3: Vertical Safe-Zone Reels/Stories Poster
    Respects top 14% (~268px) and bottom 20% (~384px) Reels/Stories UI safe zones!
    """
    W, H = 1080, 1920
    if bg_img is not None:
        canvas = ImageOps.fit(bg_img.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS).convert("RGBA")
    else:
        blurred = ImageOps.fit(prod_img.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(44))
        dark_overlay = Image.new("RGB", (W, H), (24, 30, 38))
        bg = Image.blend(blurred, dark_overlay, 0.42)
        canvas = bg.convert("RGBA")
        # Hero product inside safe central stage (y=360..1240)
        place_product_card(canvas, prod_img, (72, 360, W - 72, 1240), radius=38, shadow=True)

    draw = ImageDraw.Draw(canvas, "RGBA")
    # Safe top zone starts at y=268
    lw = draw_brand_logo(canvas, meta.get("logoPath"), meta.get("brandLabel"), 72, 272, height=58, dark_pill=True)

    tag_txt = "精選影音推薦" if is_video_cover else (meta.get("badgeText") or "人氣熱銷推薦")
    f_tag = load_font(25, bold=True)
    tb = draw.textbbox((0, 0), tag_txt, font=f_tag)
    tw = tb[2] - tb[0] + 36
    draw.rounded_rectangle((72 + lw + 14, 275, 72 + lw + 14 + tw, 327), radius=26, fill=(13, 148, 136, 232))
    draw.text((72 + lw + 32, 287 - tb[1] // 2), tag_txt, font=f_tag, fill=(255, 255, 255, 255))

    # Safe bottom card above bottom 20% (bottom safe line y = 1920 - 360 = 1560)
    draw.rounded_rectangle((64, 1268, W - 64, 1554), radius=32, fill=(18, 24, 33, 238), outline=(255, 255, 255, 48), width=2)
    f_hook = load_font(44, bold=True)
    f_pt = load_font(28, bold=False)
    f_price = load_font(44, bold=True)
    f_cta = load_font(28, bold=True)

    hook = meta.get("hook") or meta.get("headline") or meta.get("titleZhTw") or "一眼看清質感細節"
    h_lines = wrap_cjk_text(draw, hook, f_hook, W - 200, max_lines=2)
    cy = 1300
    for ln in h_lines:
        draw.text((98, cy), ln, font=f_hook, fill=(255, 255, 255, 255))
        cy += 56

    pts = meta.get("sellingPoints") or []
    if pts:
        draw.text((98, min(1426, cy + 2)), "✔ " + "  ✔ ".join([str(x)[:12] for x in pts[:2]]), font=f_pt, fill=(167, 243, 208, 255))

    price_val = int(round(float(meta.get("sellPrice") or 0)))
    price_str = f"NT${price_val:,}" if price_val > 0 else "限時特惠"
    draw.text((98, 1474), price_str, font=f_price, fill=(251, 191, 36, 255))

    cta_txt = f"{meta.get('cta') or '立即選購'} ›"
    cb = draw.textbbox((0, 0), cta_txt, font=f_cta)
    cw = cb[2] - cb[0] + 52
    draw.rounded_rectangle((W - 98 - cw, 1472, W - 98, 1534), radius=31, fill=(234, 88, 12, 255))
    draw.text((W - 98 - cw + 26, 1488 - cb[1] // 2), cta_txt, font=f_cta, fill=(255, 255, 255, 255))

    final = canvas.convert("RGB")
    final.save(out_path, format="JPEG", quality=93, subsampling=0)
    with Image.open(out_path) as check_im:
        real_w, real_h = check_im.size
    return {"width": int(real_w), "height": int(real_h), "path": out_path}


def generate_soft_audio_wav(wav_path, duration_sec=6.0, sample_rate=24000):
    """Generates a gentle pleasant stereo chime/ambient audio track when live TTS audio is absent,
    ensuring the delivered .mp4 always contains a valid AAC audio stream."""
    total_samples = int(duration_sec * sample_rate)
    freqs = [261.63, 329.63, 392.00, 523.25]
    with wave.open(wav_path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(total_samples):
            t = i / sample_rate
            env = min(1.0, t / 0.35) * min(1.0, max(0.0, (duration_sec - t) / 0.6))
            note_idx = int(t / 1.5) % len(freqs)
            f = freqs[note_idx]
            val = 0.045 * env * (math.sin(2 * math.pi * f * t) + 0.4 * math.sin(2 * math.pi * (f * 1.5) * t))
            sample = max(-32767, min(32767, int(val * 32767)))
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))


def render_video_overlay_png(overlay_path, meta, subtitle_text, phase_idx):
    """Renders transparent 1080x1920 RGBA overlay with Brand LOGO, top hook banner, price badge, and crisp Traditional Chinese subtitle."""
    W, H = 1080, 1920
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(ov, "RGBA")

    # Top safe-zone brand logo + product clarity badge
    lw = draw_brand_logo(ov, meta.get("logoPath"), meta.get("brandLabel"), 64, 256, height=56, dark_pill=True)
    price_val = int(round(float(meta.get("sellPrice") or 0)))
    if price_val > 0:
        p_txt = f"NT${price_val:,}"
        f_p = load_font(30, bold=True)
        pb = draw.textbbox((0, 0), p_txt, font=f_p)
        pw = pb[2] - pb[0] + 38
        draw.rounded_rectangle((W - 64 - pw, 258, W - 64, 312), radius=27, fill=(220, 38, 38, 236))
        draw.text((W - 64 - pw + 19, 270 - pb[1] // 2), p_txt, font=f_p, fill=(255, 255, 255, 255))

    # Top text layer (consistent across video)
    top_title = (meta.get("titleZhTw") or "門市嚴選實拍")[:18]
    f_top = load_font(34, bold=True)
    tb = draw.textbbox((0, 0), top_title, font=f_top)
    tw = tb[2] - tb[0] + 44
    draw.rounded_rectangle(((W - tw) // 2, 336, (W + tw) // 2, 396), radius=18, fill=(15, 23, 42, 188))
    draw.text(((W - (tb[2] - tb[0])) // 2, 349 - tb[1] // 2), top_title, font=f_top, fill=(255, 255, 255, 255))

    # Dynamic burned-in Traditional Chinese subtitle bar in safe lower-third (y=1330..1530)
    if subtitle_text:
        f_sub = load_font(40, bold=True)
        lines = wrap_cjk_text(draw, subtitle_text, f_sub, W - 210, max_lines=2)
        box_h = 44 + len(lines) * 54
        by1 = 1360
        draw.rounded_rectangle((68, by1, W - 68, by1 + box_h), radius=26, fill=(17, 24, 39, 230), outline=(251, 191, 36, 175), width=3)
        cy = by1 + 20
        for ln in lines:
            lb = draw.textbbox((0, 0), ln, font=f_sub)
            lw_txt = lb[2] - lb[0]
            draw.text(((W - lw_txt) // 2, cy - lb[1] // 3), ln, font=f_sub, fill=(255, 255, 255, 255))
            cy += 52

    if phase_idx == 2:
        cta_txt = f"▼ {meta.get('cta') or '立即選購'} · 現貨直發"
        f_cta = load_font(30, bold=True)
        cb = draw.textbbox((0, 0), cta_txt, font=f_cta)
        cw = cb[2] - cb[0] + 58
        draw.rounded_rectangle(((W - cw) // 2, 1510, (W + cw) // 2, 1568), radius=29, fill=(13, 148, 136, 245))
        draw.text(((W - (cb[2] - cb[0])) // 2, 1524 - cb[1] // 2), cta_txt, font=f_cta, fill=(255, 255, 255, 255))

    ov.save(overlay_path, format="PNG")


def compose_video_9x16(prod_paths, base_video_path, tts_audio_path, meta, out_video_path, out_cover_path, keyframe_dir):
    """Synthesizes 1080x1920 9:16 H.264 MP4 finished ad video + 9:16 cover + 3 inspection keyframes."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("系統未安裝 ffmpeg，無法壓製 9:16 成品影片")

    W, H = 1080, 1920
    primary_img = open_rgb_or_rgba(prod_paths[0])

    # 1. Always compose crisp 9:16 cover image anchored to product photo
    compose_9x16(primary_img, None, meta, out_cover_path, is_video_cover=True)

    subtitles = meta.get("subtitles") or []
    pts = meta.get("sellingPoints") or []
    sub_0 = subtitles[0] if len(subtitles) > 0 else (meta.get("hook") or f"一眼看清！{meta.get('titleZhTw') or '人氣精選實拍'}")
    sub_1 = subtitles[1] if len(subtitles) > 1 else (pts[0] if len(pts) > 0 else "細節質感實拍，舒適百搭不挑人")
    sub_2 = subtitles[2] if len(subtitles) > 2 else f"限時優惠 NT${int(round(float(meta.get('sellPrice') or 0))):,} · 點擊下方{meta.get('cta') or '立即選購'}"

    tmpdir = tempfile.mkdtemp(prefix="ggtj_vid_")
    try:
        ov0 = os.path.join(tmpdir, "ov0.png")
        ov1 = os.path.join(tmpdir, "ov1.png")
        ov2 = os.path.join(tmpdir, "ov2.png")
        render_video_overlay_png(ov0, meta, sub_0, 0)
        render_video_overlay_png(ov1, meta, sub_1, 1)
        render_video_overlay_png(ov2, meta, sub_2, 2)

        audio_in = tts_audio_path if (tts_audio_path and os.path.exists(tts_audio_path)) else ""
        if not audio_in:
            audio_in = os.path.join(tmpdir, "ambient.wav")
            generate_soft_audio_wav(audio_in, duration_sec=6.0)

        if base_video_path and os.path.exists(base_video_path):
            # Overlay Brand LOGO + timed Traditional Chinese subtitle layers + audio onto AI base video
            cmd = [
                ffmpeg_bin, "-y",
                "-i", base_video_path,
                "-loop", "1", "-t", "6", "-i", ov0,
                "-loop", "1", "-t", "6", "-i", ov1,
                "-loop", "1", "-t", "6", "-i", ov2,
                "-i", audio_in,
                "-filter_complex",
                "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[bg];"
                "[bg][1:v]overlay=0:0:enable='between(t,0,2.0)'[v1];"
                "[v1][2:v]overlay=0:0:enable='between(t,2.0,4.0)'[v2];"
                "[v2][3:v]overlay=0:0:enable='gte(t,4.0)'[vout]",
                "-map", "[vout]", "-map", "4:a",
                "-t", "6", "-r", "24",
                "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "128k", "-shortest",
                out_video_path
            ]
            subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        else:
            # Build 3 crisp 1080x1920 stage plates from real Woniugou product photos (first 2s = crystal-clear full product!)
            imgs = [open_rgb_or_rgba(p) for p in prod_paths[:3] if os.path.exists(p)]
            if not imgs:
                imgs = [primary_img]
            while len(imgs) < 3:
                imgs.append(imgs[len(imgs) % len(imgs)])

            seg_paths = []
            ovs = [ov0, ov1, ov2]
            zoom_Boxes = [
                (64, 410, W - 64, 1330),   # 0-2s: Full crystal-clear product center stage ("前 2 秒看清产品是什么")
                (44, 390, W - 44, 1340),   # 2-4s: Closer detail / angle 2
                (68, 420, W - 68, 1320),   # 4-6s: Showcase + CTA closing
            ]
            for idx in range(3):
                im_src = imgs[idx]
                blurred = ImageOps.fit(im_src.convert("RGB"), (W, H), method=Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(42))
                dark = Image.new("RGB", (W, H), (20, 26, 35))
                plate = Image.blend(blurred, dark, 0.40).convert("RGBA")
                place_product_card(plate, im_src, zoom_Boxes[idx], radius=36, shadow=True)
                ov_im = Image.open(ovs[idx]).convert("RGBA")
                plate.alpha_composite(ov_im)
                frame_p = os.path.join(tmpdir, f"plate_{idx}.jpg")
                plate.convert("RGB").save(frame_p, format="JPEG", quality=94)
                seg_p = os.path.join(tmpdir, f"seg_{idx}.mp4")
                zoom_expr = "min(zoom+0.0018,1.06)" if idx != 1 else "if(eq(on,1),1.06,max(1.0,zoom-0.0018))"
                subprocess.run([
                    ffmpeg_bin, "-y",
                    "-loop", "1", "-i", frame_p,
                    "-vf", f"zoompan=z='{zoom_expr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=48:s=1080x1920:fps=24,setsar=1",
                    "-t", "2", "-r", "24",
                    "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
                    seg_p
                ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                seg_paths.append(seg_p)

            concat_txt = os.path.join(tmpdir, "concat.txt")
            with open(concat_txt, "w", encoding="utf-8") as cf:
                for sp in seg_paths:
                    cf.write(f"file '{sp}'\n")

            subprocess.run([
                ffmpeg_bin, "-y",
                "-f", "concat", "-safe", "0", "-i", concat_txt,
                "-i", audio_in,
                "-map", "0:v", "-map", "1:a",
                "-t", "6",
                "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                "-c:a", "aac", "-b:a", "128k", "-shortest",
                out_video_path
            ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        # Extract keyframes at 0.6s, 1.5s, 3.2s for 4-item VLM inspection ("前 2 秒看清产品是什么")
        keyframes = []
        if keyframe_dir:
            os.makedirs(keyframe_dir, exist_ok=True)
            for idx, ts in enumerate(["0.6", "1.5", "3.2"]):
                kf_p = os.path.join(keyframe_dir, f"kf_{idx}_{ts.replace('.', 'p')}s.jpg")
                subprocess.run([
                    ffmpeg_bin, "-y", "-ss", ts, "-i", out_video_path,
                    "-frames:v", "1", "-q:v", "3", kf_p
                ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                if os.path.exists(kf_p):
                    keyframes.append(kf_p)

        # Probe output video duration & dimensions via ffprobe
        ffprobe_bin = shutil.which("ffprobe")
        width, height, duration, has_audio = 1080, 1920, 6.0, True
        if ffprobe_bin:
            pr = subprocess.run([
                ffprobe_bin, "-v", "error", "-show_entries", "stream=codec_type,width,height,duration",
                "-of", "json", out_video_path
            ], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            if pr.returncode == 0:
                pjson = json.loads(pr.stdout or "{}")
                streams = pjson.get("streams") or []
                v_st = next((s for s in streams if s.get("codec_type") == "video"), None)
                a_st = next((s for s in streams if s.get("codec_type") == "audio"), None)
                if v_st:
                    width = int(v_st.get("width") or 1080)
                    height = int(v_st.get("height") or 1920)
                    duration = round(float(v_st.get("duration") or 6.0), 2)
                has_audio = a_st is not None

        # Probe actual saved cover dimensions from disk
        cov_w, cov_h = 0, 0
        if os.path.exists(out_cover_path):
            with Image.open(out_cover_path) as cov_im:
                cov_w, cov_h = cov_im.size

        return {
            "video": {"width": width, "height": height, "durationSec": duration, "hasAudio": has_audio, "path": out_video_path},
            "cover": {"width": int(cov_w), "height": int(cov_h), "path": out_cover_path},
            "keyframes": keyframes,
        }
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Missing JSON spec path"}))
        sys.exit(1)
    spec_path = sys.argv[1]
    with open(spec_path, "r", encoding="utf-8") as f:
        spec = json.load(f)

    action = spec.get("action")
    meta = spec.get("meta") or {}

    if action == "compose_images":
        prod_path = spec["productImagePath"]
        prod_im = open_rgb_or_rgba(prod_path)
        bg_paths = spec.get("bgPaths") or {}
        outs = spec["outputPaths"]

        bg_4x5 = open_rgb_or_rgba(bg_paths["4x5"]) if bg_paths.get("4x5") and os.path.exists(bg_paths["4x5"]) else None
        bg_1x1 = open_rgb_or_rgba(bg_paths["1x1"]) if bg_paths.get("1x1") and os.path.exists(bg_paths["1x1"]) else None
        bg_9x16 = open_rgb_or_rgba(bg_paths["9x16"]) if bg_paths.get("9x16") and os.path.exists(bg_paths["9x16"]) else None

        r_4x5 = compose_4x5(prod_im, bg_4x5, meta, outs["4x5"])
        r_1x1 = compose_1x1(prod_im, bg_1x1, meta, outs["1x1"])
        r_9x16 = compose_9x16(prod_im, bg_9x16, meta, outs["9x16"], is_video_cover=False)
        print(json.dumps({"ok": True, "assets": {"4x5": r_4x5, "1x1": r_1x1, "9x16": r_9x16}}))
        return

    if action == "compose_video":
        prod_paths = spec.get("productImagePaths") or []
        res = compose_video_9x16(
            prod_paths=prod_paths,
            base_video_path=spec.get("baseVideoPath") or "",
            tts_audio_path=spec.get("ttsAudioPath") or "",
            meta=meta,
            out_video_path=spec["outVideoPath"],
            out_cover_path=spec["outCoverPath"],
            keyframe_dir=spec.get("keyframeDir") or "",
        )
        print(json.dumps({"ok": True, **res}))
        return

    print(json.dumps({"ok": False, "error": f"Unknown action: {action}"}))
    sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)
