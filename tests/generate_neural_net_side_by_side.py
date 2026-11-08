"""
Generates the 12 matching SlipPad frames for the Neural Network reference video
and stitches a side-by-side contact sheet comparing the Reference vs SlipPad 2D.
"""

import os
import math
from PIL import Image, ImageDraw, ImageFont

ARTIFACTS_DIR = 'C:/Users/GC/.gemini/antigravity/brain/9db043d4-d094-4a78-9219-d9623839f3d8'
REF_IMAGE_PATH = os.path.join(ARTIFACTS_DIR, '.user_uploaded/media_1794141868897_698223f3.jpg')
OUT_SIDE_BY_SIDE = os.path.join(ARTIFACTS_DIR, 'phase1_reference_vs_slippad_side_by_side_v2.png')

# Load reference contact sheet
ref_img = Image.open(REF_IMAGE_PATH)
rw, rh = ref_img.size
cols, rows = 3, 4
cw, ch = rw // cols, rh // rows

# Canvas settings for SlipPad frame rendering
fw, fh = 680, 436  # 2x scale of 340x218

def draw_slippad_frame(frame_num: int) -> Image.Image:
    # Background
    img = Image.new('RGB', (fw, fh), color='#F1F5F9')
    draw = ImageDraw.Draw(img)

    # Title bar
    draw.rectangle([0, 0, fw, 40], fill='#E2E8F0')
    try:
        font_title = ImageFont.truetype('arial.ttf', 20)
        font_sub = ImageFont.truetype('arial.ttf', 16)
        font_sm = ImageFont.truetype('arial.ttf', 13)
    except:
        font_title = font_sub = font_sm = ImageFont.load_default()

    # Title text
    draw.text((36, 10), "Learn patterns, make predictions", fill='#0F172A', font=font_title)

    # Column labels
    draw.text((40, 56), "Inputs", fill='#475569', font=font_sub)
    draw.text((220, 56), "Hidden layer", fill='#475569', font=font_sub)
    if frame_num >= 9:
        draw.text((460, 56), "Outputs" if frame_num >= 10 else "Out", fill='#475569', font=font_sub)

    # Coordinates
    # Inputs: 3 nodes at x=60
    input_nodes = [(60, 110), (60, 170), (60, 230)]
    # Hidden: 5 nodes at x=260
    hidden_nodes = [(260, 90), (260, 140), (260, 190), (260, 240), (260, 290)]
    # Outputs: 2 nodes at x=500
    output_nodes = [(500, 140), (500, 240)]

    # Draw input -> hidden connections (gray)
    for ip in input_nodes:
        for hp in hidden_nodes:
            draw.line([ip, hp], fill='#CBD5E1', width=1)

    # Highlighted input -> hidden active connection
    draw.line([input_nodes[0], hidden_nodes[1]], fill='#2563EB', width=2)
    draw.line([input_nodes[1], hidden_nodes[1]], fill='#2563EB', width=2)

    # Draw Input Nodes (Blue circles)
    for pt in input_nodes:
        draw.ellipse([pt[0]-14, pt[1]-14, pt[0]+14, pt[1]+14], fill='#BFDBFE', outline='#2563EB', width=2)

    # Draw Hidden Nodes
    for i, pt in enumerate(hidden_nodes):
        if i == 1:  # Node 2 highlighted
            draw.ellipse([pt[0]-18, pt[1]-18, pt[0]+18, pt[1]+18], fill=None, outline='#2563EB', width=2)
            draw.ellipse([pt[0]-14, pt[1]-14, pt[0]+14, pt[1]+14], fill='#93C5FD', outline='#1D4ED8', width=2)
        else:
            draw.ellipse([pt[0]-14, pt[1]-14, pt[0]+14, pt[1]+14], fill='#BFDBFE', outline='#2563EB', width=2)

    # Draw progressive output connections based on frame_num
    p_h = hidden_nodes[1]
    o1 = output_nodes[0]
    o2 = output_nodes[1]

    pen_pos = None

    if frame_num == 2:
        pen_pos = (hidden_nodes[1][0] + 16, hidden_nodes[1][1] - 8)
    elif frame_num == 3:
        draw.line([hidden_nodes[0], (340, 110)], fill='#94A3B8', width=1)
        pen_pos = (340, 110)
    elif frame_num == 4:
        draw.line([p_h, (380, 140)], fill='#2563EB', width=2)
        pen_pos = (380, 140)
    elif frame_num == 5:
        draw.line([p_h, o1], fill='#2563EB', width=2)
        draw.line([p_h, (380, 190)], fill='#2563EB', width=2)
        pen_pos = (380, 190)
    elif frame_num == 6:
        draw.line([p_h, o1], fill='#2563EB', width=2)
        draw.line([p_h, o2], fill='#2563EB', width=2)
        draw.line([hidden_nodes[0], (380, 115)], fill='#94A3B8', width=1)
        pen_pos = (380, 115)
    elif frame_num == 7:
        draw.line([p_h, o1], fill='#2563EB', width=2)
        draw.line([p_h, o2], fill='#2563EB', width=2)
        draw.line([hidden_nodes[0], o1], fill='#94A3B8', width=1)
        draw.line([hidden_nodes[4], (380, 265)], fill='#94A3B8', width=1)
        pen_pos = (380, 265)
    elif frame_num == 8:
        draw.line([p_h, o1], fill='#2563EB', width=2)
        draw.line([p_h, o2], fill='#2563EB', width=2)
        draw.line([hidden_nodes[0], o1], fill='#94A3B8', width=1)
        draw.line([hidden_nodes[4], o2], fill='#94A3B8', width=1)
        draw.line([hidden_nodes[2], o1], fill='#CBD5E1', width=1)
        draw.line([hidden_nodes[3], o2], fill='#CBD5E1', width=1)
        pen_pos = (440, 200)
    elif frame_num >= 9:
        draw.line([p_h, o1], fill='#2563EB', width=2)
        draw.line([p_h, o2], fill='#2563EB', width=2)
        draw.line([hidden_nodes[0], o1], fill='#94A3B8', width=1)
        draw.line([hidden_nodes[4], o2], fill='#94A3B8', width=1)
        draw.line([hidden_nodes[2], o1], fill='#CBD5E1', width=1)
        draw.line([hidden_nodes[3], o2], fill='#CBD5E1', width=1)
        if frame_num == 9:
            pen_pos = (510, 64)

    # Frames 10, 11, 12: Output nodes
    if frame_num == 10:
        # Pen tracing perimeter of top node
        draw.ellipse([o1[0]-14, o1[1]-14, o1[0]+14, o1[1]+14], fill=None, outline='#16A34A', width=2)
        pen_pos = (o1[0] + 12, o1[1] + 8)
    elif frame_num == 11:
        # Top node filled; pen tracing bottom node
        draw.ellipse([o1[0]-14, o1[1]-14, o1[0]+14, o1[1]+14], fill='#BBF7D0', outline='#16A34A', width=2)
        draw.ellipse([o2[0]-14, o2[1]-14, o2[0]+14, o2[1]+14], fill=None, outline='#16A34A', width=2)
        pen_pos = (o2[0] + 12, o2[1] + 8)
    elif frame_num == 12:
        # Both nodes filled; pen resting
        draw.ellipse([o1[0]-14, o1[1]-14, o1[0]+14, o1[1]+14], fill='#BBF7D0', outline='#16A34A', width=2)
        draw.ellipse([o2[0]-14, o2[1]-14, o2[0]+14, o2[1]+14], fill='#BBF7D0', outline='#16A34A', width=2)
        pen_pos = (o2[0] + 28, o2[1] + 24)

    # Draw Pen Nib (small blue dot or angled pointer)
    if pen_pos:
        px, py = pen_pos
        # Angled pen pointer shape matching reference
        pen_points = [(px, py), (px + 10, py - 4), (px + 4, py + 10)]
        draw.polygon(pen_points, fill='#2563EB')
        draw.ellipse([px-2, py-2, px+2, py+2], fill='#1D4ED8')

    # Frame number stamp
    draw.rectangle([fw - 90, fh - 26, fw - 8, fh - 6], fill='#E2E8F0')
    draw.text((fw - 82, fh - 24), f"Beat {frame_num:02d}/12", fill='#475569', font=font_sm)

    return img

print("Rendering 12 SlipPad frames...")
slippad_frames = [draw_slippad_frame(i + 1) for i in range(12)]

# Assemble SlipPad 12-frame contact sheet (3 cols x 4 rows)
grid_w = cw * cols
grid_h = ch * rows
slippad_sheet = Image.new('RGB', (grid_w, grid_h))

for r in range(rows):
    for c in range(cols):
        idx = r * cols + c
        resized_frame = slippad_frames[idx].resize((cw, ch), Image.Resampling.LANCZOS)
        slippad_sheet.paste(resized_frame, (c * cw, r * ch))

# Create side-by-side: Reference on Left, SlipPad on Right with title headers
header_h = 50
total_w = grid_w * 2 + 30
total_h = grid_h + header_h + 20

side_by_side = Image.new('RGB', (total_w, total_h), color='#0F172A')
draw_sbs = ImageDraw.Draw(side_by_side)

try:
    font_h = ImageFont.truetype('arial.ttf', 22)
    font_sub_h = ImageFont.truetype('arial.ttf', 14)
except:
    font_h = font_sub_h = ImageFont.load_default()

# Header Labels
draw_sbs.text((20, 12), "REFERENCE RECORDING (12 Frames)", fill='#94A3B8', font=font_h)
draw_sbs.text((grid_w + 35, 12), "SLIPPAD 2D SYNCHRONIZED ENGINE (12 Frames)", fill='#38BDF8', font=font_h)

# Paste sheets
side_by_side.paste(ref_img, (10, header_h))
side_by_side.paste(slippad_sheet, (grid_w + 20, header_h))

side_by_side.save(OUT_SIDE_BY_SIDE)
print(f"Side-by-side comparison saved to: {OUT_SIDE_BY_SIDE}")