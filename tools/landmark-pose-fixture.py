#!/usr/bin/env python3
"""Build held-out spatial SIFT correspondences for the Node pose control."""
import argparse, json
import cv2
import numpy as np
from importlib.machinery import SourceFileLoader
from pathlib import Path
spike = SourceFileLoader("landmark_spike", str(Path(__file__).with_name("landmark-sift-spike.py"))).load_module()
load, prep, distinct_descriptors = spike.load, spike.prep, spike.distinct_descriptors

p=argparse.ArgumentParser(); p.add_argument('target'); p.add_argument('reference'); p.add_argument('target_id'); p.add_argument('reference_id'); args=p.parse_args()
cv2.setNumThreads(1); cv2.setRNGSeed(12345)
a,am=load(args.target); b,bm=load(args.reference)
x,sx=prep(a,1024,'original'); y,sy=prep(b,1024,'original')
sift=cv2.SIFT_create(nfeatures=4000,contrastThreshold=.02)
kx,dx=sift.detectAndCompute(x,None); ky,dy=sift.detectAndCompute(y,None)
kx,dx,ax=distinct_descriptors(kx,dx); ky,dy,ay=distinct_descriptors(ky,dy)
if dx is None or dy is None or len(dx)<2 or len(dy)<2: raise SystemExit('insufficient-descriptors')
bf=cv2.BFMatcher(); forward=bf.knnMatch(dx,dy,k=2); back=bf.knnMatch(dy,dx,k=2)
inv={m.queryIdx:m.trainIdx for pair in back if len(pair)==2 for m,n in [pair] if m.distance < .75*n.distance}
pairs=[m for pair in forward if len(pair)==2 for m,n in [pair] if m.distance < .75*n.distance and inv.get(m.trainIdx)==m.queryIdx]
unique=[]; used_x=set();used_y=set()
for m in sorted(pairs,key=lambda m:(m.distance,m.queryIdx,m.trainIdx)):
    px=tuple(round(v,1) for v in kx[m.queryIdx].pt); py=tuple(round(v,1) for v in ky[m.trainIdx].pt)
    if px in used_x or py in used_y: continue
    used_x.add(px);used_y.add(py);unique.append(m)
records=[]
for m in unique:
    px=kx[m.queryIdx].pt;py=ky[m.trainIdx].pt
    records.append({'source':{'x':px[0]/sx,'y':px[1]/sx},'target':{'x':py[0]/sy,'y':py[1]/sy},'block':[min(3,int(px[0]/x.shape[1]*4)),min(3,int(px[1]/x.shape[0]*4))]})
training=[r for r in records if (r['block'][0]+r['block'][1])%4 != 0]
heldout=[r for r in records if (r['block'][0]+r['block'][1])%4 == 0]
inliers=[]; h=None
if len(training)>=4:
    src=np.float32([[r['source']['x'],r['source']['y']] for r in training]);dst=np.float32([[r['target']['x'],r['target']['y']] for r in training]); H,mask=cv2.findHomography(src,dst,cv2.RANSAC,3,maxIters=5000,confidence=.995)
    if H is not None and mask is not None:
        inliers=[r for r,keep in zip(training,mask.ravel()) if keep];h=H.tolist()
print(json.dumps({'version':1,'opencv':cv2.__version__,'target':dict(am,id=args.target_id),'reference':dict(bm,id=args.reference_id),'seed':12345,'method':'SIFT ratio mutual; deduplicated; spatial holdout precedes RANSAC','ambiguousDescriptors':[ax,ay],'matches':len(records),'trainingCount':len(training),'trainingInliers':inliers,'heldout':heldout,'homography':h},allow_nan=False))
