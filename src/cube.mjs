// 实体滚印关 · 刚体姿态与真实滚落几何
// 姿态用三个材料方向的当前世界单位向量表示：
//   u  材料 U 面外法向（墨面）
//   e  材料 E 向（固定原针，只在面内切向，永远与 u 垂直）
//   s  材料 S 向（非对称 L 墨头短支，s = a × n 的刚体方向）
// 初始：u=U、e=E、s=S。

export const directions = Object.freeze(['E','W','N','S']);

export const axisVectors = Object.freeze({
  E:Object.freeze([1,0,0]), W:Object.freeze([-1,0,0]),
  N:Object.freeze([0,1,0]), S:Object.freeze([0,-1,0]),
  U:Object.freeze([0,0,1]), D:Object.freeze([0,0,-1]),
});

export const axisNames = Object.freeze(Object.keys(axisVectors));

const clean = value => Object.is(value,-0) ? 0 : value;
export const cross = ([x,y,z],[a,b,c]) => [clean(y*c-z*b), clean(z*a-x*c), clean(x*b-y*a)];
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sameAxis = (v,w) => dot(v,w) === 1;

export function axisName(vector) {
  const name = axisNames.find(face => sameAxis(vector,axisVectors[face]));
  if (!name) throw new RangeError('姿态向量必须是六个世界有原向标之一。');
  return name;
}

// 各方向滚动时世界方向轴的轮换表：v -> R v
// 全部为绕真实地面接触棱转 90 度（从静止直接落到相邻格的终姿态）。
const cycles = Object.freeze({
  E:Object.freeze({U:'E', E:'D', D:'W', W:'U'}),
  W:Object.freeze({U:'W', W:'D', D:'E', E:'U'}),
  N:Object.freeze({U:'N', N:'D', D:'S', S:'U'}),
  S:Object.freeze({U:'S', S:'D', D:'N', N:'U'}),
});

const rotateOne = (cycle, vector) => axisVectors[cycle[axisName(vector)] ?? axisName(vector)].map(clean);
export const rotateVector = (direction, vector) => rotateOne(cycles[direction], vector);

// 棋盘整格位移：x 向 E，y 向 N。
export const stepOffset = Object.freeze({
  E:[1,0], W:[-1,0], N:[0,1], S:[0,-1],
});

export function initialPose() {
  return {u:axisVectors.U.slice(), e:axisVectors.E.slice(), s:axisVectors.S.slice()};
}

export function poseNames(pose) {
  return {u:axisName(pose.u), e:axisName(pose.e), s:axisName(pose.s)};
}

// 一次真实滚落：位置、墨面法向、固定针向、短支同时刚体转动。
export function rollPose(pose, direction) {
  if (!Object.hasOwn(stepOffset, direction)) throw new RangeError('只能向 E/W/N/S 相邻格滚落。');
  return {
    u:rotateVector(direction, pose.u),
    e:rotateVector(direction, pose.e),
    s:rotateVector(direction, pose.s),
  };
}
