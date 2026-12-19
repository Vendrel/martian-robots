#!/usr/bin/env python3
"""Isolated OpenCV research benchmark; never used by the extension runtime."""
import argparse, hashlib, json, time
import cv2
import numpy as np

cv2.setNumThreads(1)
cv2.setRNGSeed(12345)

def load(path):
    with open(path, 'rb') as f: data = f.read()
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE)
    if image is None: raise ValueError('image-decode-failed')
    return image, {'path': path, 'sha256': hashlib.sha256(data).hexdigest(), 'width': image.shape[1], 'height': image.shape[0]}

def prep(image, length, variant):
    scale = length / max(image.shape)
    image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    if variant == 'smooth': image = cv2.GaussianBlur(image, (3, 3), 0.8)
    if variant == 'clahe': image = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(image)
    return image, scale

def distinct_descriptors(keypoints, descriptors):
    # Reject descriptors that recur at a different image position: a geometric
    # consensus of repeated texture alone is not evidence of unique overlap.
    if descriptors is None or len(descriptors) < 2: return keypoints, descriptors, 0
    neighbors = cv2.BFMatcher().knnMatch(descriptors, descriptors, k=min(8, len(descriptors)))
    keep = []
    for i, group in enumerate(neighbors):
        point = keypoints[i].pt
        ambiguous = any(m.trainIdx != i and m.distance < 10 and
                        np.hypot(point[0]-keypoints[m.trainIdx].pt[0], point[1]-keypoints[m.trainIdx].pt[1]) > 8
                        for m in group)
        if not ambiguous: keep.append(i)
    return [keypoints[i] for i in keep], descriptors[keep] if keep else None, len(keypoints)-len(keep)

def measure(a, b, length, variant, reference_length=None):
    t = time.monotonic()
    x, sx = prep(a, length, variant); y, sy = prep(b, reference_length or length, variant)
    sift = cv2.SIFT_create(nfeatures=4000, contrastThreshold=0.02)
    kx, dx = sift.detectAndCompute(x, None); ky, dy = sift.detectAndCompute(y, None)
    counts = [len(kx), len(ky)]
    kx, dx, ax = distinct_descriptors(kx, dx); ky, dy, ay = distinct_descriptors(ky, dy)
    result = {'longSide': length, 'referenceLongSide': reference_length or length, 'variant': variant, 'keypoints': counts, 'ambiguousDescriptors': [ax, ay], 'matches': 0, 'inliers': 0, 'medianSymmetricOriginalPx': None, 'cells': [0, 0]}
    if dx is None or dy is None or len(dx) < 2 or len(dy) < 2: return result
    bf = cv2.BFMatcher()
    forward, backward = bf.knnMatch(dx, dy, k=2), bf.knnMatch(dy, dx, k=2)
    inv = {m.queryIdx: m.trainIdx for pair in backward if len(pair) == 2 for m, n in [pair] if m.distance < .75*n.distance}
    pairs = [m for pair in forward if len(pair) == 2 for m,n in [pair] if m.distance < .75*n.distance and inv.get(m.trainIdx) == m.queryIdx]
    # SIFT can emit several orientations at the same physical keypoint.
    unique, used_x, used_y = [], set(), set()
    for match in sorted(pairs, key=lambda m: (m.distance, m.queryIdx, m.trainIdx)):
        px = tuple(round(v, 1) for v in kx[match.queryIdx].pt)
        py = tuple(round(v, 1) for v in ky[match.trainIdx].pt)
        if px in used_x or py in used_y: continue
        unique.append(match); used_x.add(px); used_y.add(py)
    pairs = unique
    result['matches'] = len(pairs)
    if len(pairs) >= 4:
        p = np.float32([kx[m.queryIdx].pt for m in pairs]).reshape(-1,1,2)
        q = np.float32([ky[m.trainIdx].pt for m in pairs]).reshape(-1,1,2)
        H, mask = cv2.findHomography(p, q, cv2.RANSAC, 3.0, maxIters=5000, confidence=.995)
        if H is not None and mask is not None and abs(np.linalg.det(H)) > 1e-12:
            keep = mask.ravel().astype(bool); p = p[keep]; q = q[keep]
            result['inliers'] = len(p)
            if len(p):
                forward_error = np.linalg.norm((cv2.perspectiveTransform(p,H)-q).reshape(-1,2),axis=1)/sy
                backward_error = np.linalg.norm((cv2.perspectiveTransform(q,np.linalg.inv(H))-p).reshape(-1,2),axis=1)/sx
                result['medianSymmetricOriginalPx'] = float(np.median((forward_error+backward_error)/2))
                result['cells'] = [len(set((min(3,int(pt[0][0]/im.shape[1]*4)), min(3,int(pt[0][1]/im.shape[0]*4))) for pt in pts)) for pts,im in ((p,x),(q,y))]
                result['cells8'] = [len(set((min(7,int(pt[0][0]/im.shape[1]*8)), min(7,int(pt[0][1]/im.shape[0]*8))) for pt in pts)) for pts,im in ((p,x),(q,y))]
                result['cellPositions8'] = [sorted(set((min(7,int(pt[0][0]/im.shape[1]*8)), min(7,int(pt[0][1]/im.shape[0]*8))) for pt in pts)) for pts,im in ((p,x),(q,y))]
                result['hullFraction'] = [float(cv2.contourArea(cv2.convexHull(pts)) / (im.shape[0]*im.shape[1])) if len(pts) >= 3 else 0 for pts,im in ((p,x),(q,y))]
    result['elapsedMs'] = round((time.monotonic()-t)*1000)
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('target')
    parser.add_argument('reference')
    parser.add_argument('--negative')
    args = parser.parse_args()
    target, target_meta = load(args.target); reference, reference_meta = load(args.reference)
    result = {'version': 1, 'opencv': cv2.__version__, 'seed': 12345, 'target': target_meta, 'reference': reference_meta, 'positive': [measure(target,reference,s,v) for s in (512,1024,2048) for v in ('original','smooth','clahe')]}
    result['unequalScales'] = [measure(target, reference, a, 'original', b) for a in (512, 1024, 2048) for b in (512, 1024, 2048) if a != b]
    center = (target.shape[1] / 2, target.shape[0] / 2)
    transform = cv2.getRotationMatrix2D(center, 20, .8)
    transformed = cv2.warpAffine(target, transform, (target.shape[1], target.shape[0]))
    yy, xx = np.indices((512, 512))
    checker = ((xx // 16 + yy // 16) % 2 * 255).astype(np.uint8)
    result['syntheticControls'] = {
        'targetRotated20DegScaled08': measure(target, transformed, 1024, 'original'),
        'uniform': measure(np.zeros((512, 512), np.uint8), np.zeros((512, 512), np.uint8), 512, 'original'),
        'repeatedPattern': measure(checker, checker, 512, 'original'),
    }
    if args.negative:
        negative, negative_meta = load(args.negative); result['negativeInput'] = negative_meta
        result['negative'] = [measure(target,negative,s,v) for s in (512,1024,2048) for v in ('original','smooth','clahe')]
    print(json.dumps(result, indent=2, allow_nan=False))

if __name__ == "__main__":
    main()
