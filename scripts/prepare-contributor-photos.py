"""Personal contributor portraits for public/contributors/<slug>.webp (slug = "nome-cognome").

Current mode (owner request 2026-12-09): CUTOUT=1 — the person cut out of the original photo, own colours
(no duotone, no exposure change), on a white background, same face size and position for everyone.
Previous mode (2026-12-08): ORIGINAL=1 — the original photos, only cropped to a face-centred square. The stylised mode that follows is kept for reference:
Background removed (white), same face size and position for everyone, exposure / contrast
homologated, Savoia duotone (#4b61d1, the colour of the "Vedi la mappa" button), photo edges and the
bottom of the frame fading into white. Source files are named "Nome Cognome.<ext>".

Not a project dependency: run it in a throw-away virtualenv
  python -m venv .venv-photos && .venv-photos/Scripts/pip install "rembg[cpu]" pillow numpy "opencv-python-headless<5"
  .venv-photos/Scripts/python scripts/prepare-contributor-photos.py "<folder with the photos>" public/contributors
MODEL_<slug>=isnet-general-use picks another segmentation model for one photo (used for andrea-romoli,
whose backlit background confused the default human-segmentation model).
"""
import sys, os, re, json
import numpy as np, cv2
from PIL import Image, ImageOps

src, out = sys.argv[1], sys.argv[2]
SIZE = 360                     # output square (displayed ~ 140 px → 2.5x)
FACE_FRAC = 0.46               # face width / output width
FACE_CY = 0.43                 # face centre, from the top
casc = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
DARK, MID, LIGHT = np.array([22, 32, 92]), np.array([75, 97, 209]), np.array([255, 255, 255])

def slug(name): return re.sub(r'[^a-z]+', '-', name.lower()).strip('-')

# ORIGINAL=1 (owner request 2026-12-08, current mode): the original photo, untouched (own colours and
# background, no cut-out, no duotone, no fades), only cropped to a square centred on the face so that it
# fills the round frame. The crop stays inside the photo (never padded) and is only resized (never enlarged
# beyond the source when avoidable). Needs only pillow, numpy and opencv.
if os.environ.get('ORIGINAL') == '1':
    report = {}
    for f in sorted(os.listdir(src)):
        name = os.path.splitext(f)[0]
        img = ImageOps.exif_transpose(Image.open(os.path.join(src, f))).convert('RGB')
        gray = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
        faces = casc.detectMultiScale(gray, 1.08, 6, minSize=(int(min(gray.shape) * 0.12),) * 2)
        if len(faces) == 0: raise SystemExit(f'no face: {f}')
        x, y, w, h = max(faces, key=lambda b: b[2] * b[3])
        side = int(round(min(w / FACE_FRAC, img.width, img.height)))
        left = int(round(min(max(x + w / 2 - side / 2, 0), img.width - side)))
        top = int(round(min(max(y + h / 2 - side * FACE_CY, 0), img.height - side)))
        crop = img.crop((left, top, left + side, top + side)).resize((SIZE, SIZE), Image.LANCZOS)
        crop.save(os.path.join(out, slug(name) + '.webp'), 'WEBP', quality=88, method=6)
        report[name] = dict(source=list(img.size), face=[int(x), int(y), int(w), int(h)], crop=[left, top, side],
                            faceShare=round(w / side, 2), upscaled=bool(side < SIZE))
    print(json.dumps(report, indent=1))
    raise SystemExit(0)

from rembg import remove, new_session
MODEL = os.environ.get('MODEL', 'u2net_human_seg')
session = new_session(MODEL)

report = {}
for f in sorted(os.listdir(src)):
    name = os.path.splitext(f)[0]
    own = os.environ.get('MODEL_' + slug(name).replace('-', '_'))
    sess = new_session(own) if own else session
    img = Image.open(os.path.join(src, f)).convert('RGB')
    rgba = remove(img, session=sess, post_process_mask=True)
    a = np.asarray(rgba)[..., 3].astype(np.float32) / 255
    rgb = np.asarray(img).astype(np.float32)
    Hs, Ws = a.shape
    ramp = max(8, int(min(Hs, Ws) * 0.10))
    yy = np.minimum(np.arange(Hs), Hs - 1 - np.arange(Hs))[:, None] / ramp
    xx = np.minimum(np.arange(Ws), Ws - 1 - np.arange(Ws))[None, :] / ramp
    edge = np.clip(np.minimum(yy, xx), 0, 1)
    edge = edge * edge * (3 - 2 * edge)   # smoothstep
    gray = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
    faces = casc.detectMultiScale(gray, 1.08, 6, minSize=(int(min(gray.shape) * 0.12),) * 2)
    if len(faces) == 0: raise SystemExit(f'no face: {f}')
    x, y, w, h = max(faces, key=lambda b: b[2] * b[3])
    # luminance of the person only, stretched to a common range (homologates exposure / contrast)
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    face = lum[y:y + h, x:x + w][a[y:y + h, x:x + w] > 0.5]
    person = lum[a > 0.5]
    lo, hi = np.percentile(person, 1.5), np.percentile(face, 97)
    t = np.clip((lum - lo) / max(hi - lo, 1), 0, 1)
    fm = np.clip((np.median(face) - lo) / max(hi - lo, 1), 0.05, 0.95)
    t = t ** (np.log(0.66) / np.log(fm))          # face mid-tone → 0.66 for every portrait
    # duotone gradient map: deep Savoia → Savoia #4b61d1 → white; CUTOUT=1 keeps the photo's own colours
    t3 = t[..., None]
    col = rgb if os.environ.get('CUTOUT') == '1' else np.where(t3 < 0.5, DARK + (MID - DARK) * (t3 / 0.5), MID + (LIGHT - MID) * ((t3 - 0.5) / 0.5))
    a = a * edge
    comp = col * a[..., None] + 255 * (1 - a[..., None])
    im = Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8))
    # framing: same face width and position for everyone
    scale = SIZE * FACE_FRAC / w
    W, H = int(round(im.width * scale)), int(round(im.height * scale))
    im = im.resize((W, H), Image.LANCZOS)
    cx, cy = (x + w / 2) * scale, (y + h / 2) * scale
    left, top = int(round(cx - SIZE / 2)), int(round(cy - SIZE * FACE_CY))
    canvas = Image.new('RGB', (SIZE, SIZE), 'white')
    canvas.paste(im, (-left, -top))
    # where the photo ends inside the square (body cut at the bottom edge of the source), fade to white
    arr = np.asarray(canvas).astype(np.float32)
    fy = np.clip((np.arange(SIZE) - SIZE * 0.80) / (SIZE * 0.20), 0, 1)[:, None, None]
    arr = arr * (1 - fy * fy) + 255 * fy * fy
    canvas = Image.fromarray(arr.astype(np.uint8))
    canvas.save(os.path.join(out, slug(name) + '.webp'), 'WEBP', quality=86, method=6)
    report[name] = dict(face=[int(x), int(y), int(w), int(h)], scale=round(scale, 3), enlarged=bool(scale > 1),
                        covers=dict(bottom=bool(H - top >= SIZE), sides=bool(left >= 0 and W - left >= SIZE)))
print(json.dumps(report, indent=1))
