"""v15: the ERDs are now Figures 3 to 3.3. Re-writes the "(see Figure ...)" labels on the erd-v13 images (Arial Bold 36)."""
from PIL import Image, ImageDraw, ImageFont
F = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 36)
SRC, OUT = 'D:/Documents/Projects/thesis/docs/paper/erd-v13/', 'D:/Documents/Projects/thesis/docs/paper/erd-v15/'
def fix(im, box, text):
    px = im.load(); pts = [(x, y) for y in range(box[1], box[3]) for x in range(box[0], box[2]) if sum(px[x, y]) < 400]
    x0, y0, x1, y1 = min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)
    bg = im.getpixel((x0 - 6, (y0 + y1) // 2)); d = ImageDraw.Draw(im); m = d.textbbox((0, 0), text, font=F)
    d.rectangle((x0 - 3, y0 - 3, x1 + 3, y1 + 3), fill=bg); d.text((x0 - m[0], y0 - m[1]), text, font=F, fill=(0, 0, 0)); print(text, x1 - x0, m[2] - m[0], bg)
for src, dst, L in [('Figure 2', 'Figure 3', [((180, 1348, 560, 1394), '(see Figure 3.2)')]),
                    ('Figure 2.1', 'Figure 3.1', [((100, 165, 400, 216), '(see Figure 3)'), ((100, 499, 400, 541), '(see Figure 3)'), ((1570, 565, 1900, 612), '(see Figure 3.2)')]),
                    ('Figure 2.3', 'Figure 3.3', [((90, 130, 570, 178), '(see Figure 3.2)')])]:
    im = Image.open(f'{SRC}{src}.png').convert('RGB')
    for b, t in L: fix(im, b, t)
    im.save(f'{OUT}{dst}.png', dpi=(300, 300))
