// A local image-space hypothesis only. It is not a camera or a depth model.
export function mapProjectivePixel(mapping,x,y){
  const h=mapping?.homography;
  if(!Array.isArray(h)||h.length!==9||!h.every(Number.isFinite)||![x,y,mapping.targetScaleX,mapping.targetScaleY,mapping.referenceScaleX,mapping.referenceScaleY,mapping.referenceWidth,mapping.referenceHeight,mapping.targetWidth,mapping.targetHeight].every(Number.isFinite)||Math.min(mapping.targetScaleX,mapping.targetScaleY,mapping.referenceScaleX,mapping.referenceScaleY,mapping.referenceWidth,mapping.referenceHeight,mapping.targetWidth,mapping.targetHeight)<=0)return null;
  const sx=x*mapping.targetScaleX,sy=y*mapping.targetScaleY,den=h[6]*sx+h[7]*sy+h[8],center=h[6]*mapping.targetWidth*mapping.targetScaleX/2+h[7]*mapping.targetHeight*mapping.targetScaleY/2+h[8];
  if(Math.abs(den)<1e-6||Math.abs(center)<1e-6||den*center<=0)return null;
  const rx=((h[0]*sx+h[1]*sy+h[2])/den)/mapping.referenceScaleX,ry=((h[3]*sx+h[4]*sy+h[5])/den)/mapping.referenceScaleY;
  if(!Number.isFinite(rx)||!Number.isFinite(ry)||rx < -mapping.referenceWidth || rx > 2*mapping.referenceWidth || ry < -mapping.referenceHeight || ry > 2*mapping.referenceHeight)return null;
  return {x:rx,y:ry};
}
