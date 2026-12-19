// Rotation-only least-squares fit for calibrated unit rays. Translation,
// unknown focal length, and lens distortion must be handled by the caller.
const norm = v => { const n = Math.hypot(...v); return n > 1e-12 && Number.isFinite(n) ? v.map(x => x / n) : null; };
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

export function rotateRay(q, v) {
  const [w,x,y,z] = q, [a,b,c] = v;
  return [(1-2*(y*y+z*z))*a+2*(x*y-z*w)*b+2*(x*z+y*w)*c, 2*(x*y+z*w)*a+(1-2*(x*x+z*z))*b+2*(y*z-x*w)*c, 2*(x*z-y*w)*a+2*(y*z+x*w)*b+(1-2*(x*x+y*y))*c];
}

export function fitRayRotation(pairs) {
  if (!Array.isArray(pairs) || pairs.length < 4) return null;
  const rays = pairs.map(p => ({ source: norm(p.source || []), target: norm(p.target || []) }));
  if (rays.some(p => !p.source || !p.target || p.source.length !== 3 || p.target.length !== 3)) return null;
  const spread = rays.some((p, i) => i && Math.abs(dot(p.source, rays[0].source)) < .9999);
  if (!spread) return null;
  // Davenport's symmetric eigenproblem; Jacobi diagonalisation avoids slow
  // gradient convergence for the narrow fields of view common on Mars.
  const b = Array.from({length:3}, () => [0,0,0]);
  for (const pair of rays) for (let i=0;i<3;i++) for (let j=0;j<3;j++) b[i][j] += pair.source[i] * pair.target[j];
  const trace = b[0][0]+b[1][1]+b[2][2];
  const z = [b[1][2]-b[2][1], b[2][0]-b[0][2], b[0][1]-b[1][0]];
  const matrix = [[trace,...z], ...Array.from({length:3},(_,i)=>[z[i],...Array.from({length:3},(_,j)=>b[i][j]+b[j][i]-(i===j?trace:0))])];
  const vectors = Array.from({length:4},(_,i)=>Array.from({length:4},(_,j)=>i===j?1:0));
  for (let iteration=0;iteration<80;iteration++) {
    let p=0, q=1; for(let i=0;i<4;i++) for(let j=i+1;j<4;j++) if(Math.abs(matrix[i][j])>Math.abs(matrix[p][q])) {p=i;q=j;}
    if(Math.abs(matrix[p][q])<1e-12) break;
    const angle=.5*Math.atan2(2*matrix[p][q],matrix[q][q]-matrix[p][p]), c=Math.cos(angle), s=Math.sin(angle);
    for(let i=0;i<4;i++) if(i!==p&&i!==q){const a=matrix[i][p],d=matrix[i][q];matrix[i][p]=matrix[p][i]=c*a-s*d;matrix[i][q]=matrix[q][i]=s*a+c*d;}
    const a=matrix[p][p],d=matrix[q][q], off=matrix[p][q];matrix[p][p]=c*c*a-2*s*c*off+s*s*d;matrix[q][q]=s*s*a+2*s*c*off+c*c*d;matrix[p][q]=matrix[q][p]=0;
    for(let i=0;i<4;i++){const a=vectors[i][p],d=vectors[i][q];vectors[i][p]=c*a-s*d;vectors[i][q]=s*a+c*d;}
  }
  const largest = [0,1,2,3].reduce((best,i)=>matrix[i][i]>matrix[best][best]?i:best,0), q=norm(vectors.map(row=>row[largest]));
  const residuals = rays.map(p => Math.acos(Math.max(-1, Math.min(1, dot(rotateRay(q, p.source), p.target)))) * 180 / Math.PI).sort((a,b) => a-b);
  return { quaternion: q, rmsDegrees: Math.sqrt(residuals.reduce((sum,x)=>sum+x*x,0)/residuals.length), maxDegrees: residuals.at(-1), count: rays.length };
}
