# 去除源站照片水印：右上角机构 logo+文字、底部摄影水印。
# 方法：分区颜色/亮度掩膜 + cv2.inpaint(TELEA)，不改动动物主体其余像素。
import cv2, numpy as np, os, shutil, glob

SRC = os.path.join(os.path.dirname(__file__), 'public', 'animals')
BAK = os.path.join(os.path.dirname(__file__), 'animals_orig')
os.makedirs(BAK, exist_ok=True)

def clean(path):
    img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return False
    H, W = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    b, g, r = img[:, :, 0].astype(int), img[:, :, 1].astype(int), img[:, :, 2].astype(int)
    red = (r > 130) & (g < 100) & (b < 100)
    mask = np.zeros((H, W), np.uint8)

    # 右上角机构 logo / 文字
    x0, x1, y0, y1 = int(0.64 * W), W, 0, int(0.13 * H)
    box_gray = gray[y0:y1, x0:x1]
    light = np.median(box_gray) > 170
    zone = np.zeros((H, W), bool)
    zone[y0:y1, x0:x1] = True
    if light:
        m = zone & ((gray < 165) | red)
    else:
        m = zone & red
    if m.sum() > 30:
        mask[m] = 255

    # 底部摄影水印
    x0, x1, y0, y1 = int(0.28 * W), int(0.72 * W), int(0.86 * H), H
    zone2 = np.zeros((H, W), bool)
    zone2[y0:y1, x0:x1] = True
    m2 = zone2 & (gray < 100)
    if 20 < m2.sum() < 0.5 * zone2.sum():
        mask[m2] = 255

    if mask.sum() == 0:
        return False
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8), iterations=2)
    out = cv2.inpaint(img, mask, 5, cv2.INPAINT_TELEA)
    ok, buf = cv2.imencode('.jpg', out, [cv2.IMWRITE_JPEG_QUALITY, 92])
    if ok:
        buf.tofile(path)
    return ok

n = 0
for p in sorted(glob.glob(os.path.join(SRC, 'a*.jpg'))):
    name = os.path.basename(p)
    bak = os.path.join(BAK, name)
    if not os.path.exists(bak):
        shutil.copy2(p, bak)
    else:
        shutil.copy2(bak, p)  # 从原图重跑，保证幂等
    if clean(p):
        n += 1
        print('cleaned', name)
    else:
        print('skip   ', name)
print('total cleaned', n)