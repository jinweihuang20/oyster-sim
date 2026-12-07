/**
 * 廣場走路同步：發送端依實際位移（不是搖桿輸入）決定 moving，釣魚中不送走路；
 * 接收端若對方在釣魚就不播腿部走路（舊版客戶端仍把搖桿當 moving 送來也有效）。
 * 純判斷，不碰 three／DOM。
 */

/** 本機水平速度超過這個（公尺／秒）才算在走；跟第三人稱 walkMovingT 同一道門檻 */
export const WALK_SYNC_SPD = 0.3;
/** 遠端：沒在走時要超過這個速度才開始播走路（遲滯上限） */
export const REMOTE_WALK_ON = 0.22;
/** 遠端：已經在走時，低於這個速度才停（遲滯下限） */
export const REMOTE_WALK_OFF = 0.08;

export type PlazaSyncMovingIn = {
  seated?: boolean;
  /** 自己正在釣魚（拋竿、等待、收線、船上或岸上任一模式） */
  fishing?: boolean;
  /** 在船上或水裡：世界座標會跟著船走，不能當成走路 */
  mounted?: boolean;
  /** 實際水平速度（公尺／秒），由位置差算出，不是搖桿 */
  speed: number;
};

/** 要不要在 Sync 裡送 moving＝走路中 */
export function plazaSyncMoving(o: PlazaSyncMovingIn): boolean {
  if (o.seated || o.fishing || o.mounted) return false;
  return o.speed > WALK_SYNC_SPD;
}

export type RemoteWalkOnIn = {
  seated?: boolean;
  /** 對方正在釣魚（岸上有 fishPost、或船上釣魚姿勢） */
  fishing?: boolean;
  /** 蹲／躺：不要被走路或站姿衰減蓋掉 */
  posed?: boolean;
  /** 由近期位移算出的水平速度 */
  moveSp: number;
  /** 對方 Sync 送來的 moving 旗標（舊版可能是搖桿，不是實際位移） */
  flagged: boolean;
  /** 上一幀是不是在播走路（遲滯） */
  prev: boolean;
};

/** 遠端這一幀要不要播走路腿部動畫 */
export function remoteWalkOn(o: RemoteWalkOnIn): boolean {
  if (o.seated || o.fishing || o.posed) return false;
  return o.prev ? (o.moveSp > REMOTE_WALK_OFF || o.flagged) : (o.moveSp > REMOTE_WALK_ON || o.flagged);
}

/** 由本機位置差算出水平速度（公尺／秒）；傳送門／坐下站起的大跳不算走路 */
export function syncWalkSpeed(prev: { x: number; z: number; t: number } | null, x: number, z: number, nowMs: number): { speed: number; samp: { x: number; z: number; t: number } } {
  let speed = 0;
  if (prev && prev.t > 0) {
    const dt = (nowMs - prev.t) * 0.001;
    const dist = Math.hypot(x - prev.x, z - prev.z);
    if (dt > 0.02 && dt < 0.5 && dist < 3) speed = dist / dt;
  }
  return { speed, samp: { x, z, t: nowMs } };
}
