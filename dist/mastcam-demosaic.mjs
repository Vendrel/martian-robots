// Mastcam image types A/B/C are raw/lossless; E/F and thumbnails are already processed.
export function mastcamDemosaicEligibility(image) {
  if (!/^MAST_(LEFT|RIGHT)$/i.test(image?.instrument || '')) return 'not-mastcam';
  const match=String(image.imageid || '').match(/^\d{4}M[LR].*([A-Z])\d\d_DXXX$/i);
  if (!match || !'ABC'.includes(match[1].toUpperCase())) return 'not-raw';
  const filter=image.extended?.filter_name ?? image.filter_name;
  if (filter != null && String(filter).trim() && !/^(?:0|(?:MASTCAM_)?[LR]0_CLEAR|CLEAR)$/i.test(String(filter).trim())) return 'non-rgb-filter';
  return filter == null || !String(filter).trim() ? 'unknown-filter' : 'rgb-filter';
}

// Bilinear interpolation, with each output channel using only samples of its own
// CFA colour. The phase describes the delivered image's top-left 2x2 pixels.
export function demosaicBayer(samples,width,height,phase) {
  if (!(samples instanceof Uint8Array || samples instanceof Uint8ClampedArray) || !Number.isInteger(width) || !Number.isInteger(height) || width<2 || height<2 || samples.length!==width*height || !['RGGB','BGGR','GRBG','GBRG'].includes(phase)) throw Error('invalid-bayer-input');
  const result=new Uint8ClampedArray(width*height*4), colours=['R','G','B'];
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const out=(y*width+x)*4;
    for(let c=0;c<3;c++) {
      const colour=colours[c];
      if(phase[(y&1)*2+(x&1)]===colour){result[out+c]=samples[y*width+x];continue}
      let sum=0,count=0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=width||yy>=height||phase[(yy&1)*2+(xx&1)]!==colour)continue;
        sum+=samples[yy*width+xx];count++;
      }
      result[out+c]=count?Math.round(sum/count):samples[y*width+x];
    }
    result[out+3]=255;
  }
  return result;
}

// NASA PDS EDR label: filter R0, FIRST_LINE=17, FIRST_LINE_SAMPLE=161,
// 1328x1184, no pixel averaging. RGGB for this exact delivered browse file
// was also checked by the user. The hash prevents applying it to changed data.
const verifiedSources={
  '3350MR1012490021502893C00_DXXX':{
    url:'https://mars.nasa.gov/msl-raw-images/msss/03350/mcam/3350MR1012490021502893C00_DXXX.jpg',
    sha256:'20a9f5a497f2878a58f347f277c445b13052d652b6481cfb80c65a787393ceac',
    filter:'MASTCAM_R0_CLEAR',phase:'RGGB',width:1328,height:1184,
    label:'https://planetarydata.jpl.nasa.gov/img/data/msl/MSLMST_0030/DATA/EDR/SURFACE/3350/3350MR1012490021502893C00_XXXX.LBL',
  },
};
export function verifiedMastcamSource(image) {
  const item=verifiedSources[image?.imageid];
  const source=image?.https_url||image?.url;
  const savedHash=image?.quality?.sourceHashes?.target;
  return item&&source===item.url&&/^MAST_RIGHT$/i.test(image?.instrument||'')&&(!savedHash||savedHash===item.sha256)?item:null;
}
