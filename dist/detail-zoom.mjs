// Transition progress is monotone and can reverse without a discontinuity.
export function createDetailZoom(){
 let value=1,from=1,target=1,start=0,duration=0,absentSince=null;
 const ease=x=>x*x*(3-2*x);
 function sample(now){if(duration){const x=Math.max(0,Math.min(1,(now-start)/duration));value=from+(target-from)*ease(x);if(x===1)duration=0}return value}
 function transition(next,now,ms){sample(now);if(target===next)return;from=value;target=next;start=now;duration=ms}
 return {update(now,near){sample(now);if(near){absentSince=null;transition(5,now,3000)}else{if(absentSince===null)absentSince=now;if(now-absentSince>=5000)transition(1,absentSince+5000,10000)}return sample(now)} };
}
export function insideDetailCone(axis,forward,verticalFov){if(!axis||!forward||!Number.isFinite(verticalFov)||verticalFov<=0)return false;const a=Math.hypot(...axis),b=Math.hypot(...forward);return a>0&&b>0&&(axis[0]*forward[0]+axis[1]*forward[1]+axis[2]*forward[2])/(a*b)>=Math.cos(verticalFov*.25)}
