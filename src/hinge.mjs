export const normals = Object.freeze({
  E:Object.freeze([1,0,0]), W:Object.freeze([-1,0,0]), N:Object.freeze([0,1,0]),
  S:Object.freeze([0,-1,0]), U:Object.freeze([0,0,1]), D:Object.freeze([0,0,-1]),
});
export const faces = Object.freeze(Object.keys(normals));
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const faceOf = vector => faces.find(face => dot(vector,normals[face])===1);
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];

export function vector(face) {
  if (!Object.hasOwn(normals,face)) throw new RangeError('请使用有原向标的面或针。');
  return normals[face];
}

export function adjacent(from) {
  const normal=vector(from);
  return faces.filter(face => dot(normal,vector(face))===0);
}

export function rim(from,to) {
  return [from,to].sort().join('');
}

export const rims = Object.freeze([...new Set(faces.flatMap(face => adjacent(face).map(to=>rim(face,to))))].sort());

export function transport(from,to,arrow) {
  const origin = vector(from), target = vector(to), pointer = vector(arrow);
  if (dot(origin,target)!==0 || dot(origin,pointer)!==0) throw new RangeError('只能沿一条真折棱送面内原针。');
  const axis = cross(origin,target);
  const along = dot(axis,pointer);
  const rotated = cross(axis,pointer).map((value,i)=>value+along*axis[i]);
  return {from,to,prior:arrow,arrow:faceOf(rotated),axis:faceOf(axis),rim:rim(from,to),contact:dot(pointer,target)};
}

export function wear({contact,rim:id}) {
  return (contact<0?0:contact>0?1:2)*(id==='EN'?2:1);
}

export function pictureAxes(face) {
  const up=face==='U'?'N':face==='D'?'S':'U';
  return {up,right:faceOf(cross(vector(up),vector(face)))};
}
