// 一段专注或一次休息到头时响的那一声（docs/ui/focus.md#番茄）：三串铃，每串两个泛音，不用音频文件，
// 也不占仓库。页面和浮窗都用这一个，两处响成一样。

/** 三声「叮铃铃」，约两秒：听得见，又不至于吓一跳。响没响出来由返回值说：浏览器不许在没碰过页面时出声、
 * 或者 AudioContext 已经用满，这时返回 `false`，页面上的「完成」照样写着，事情没被这一声拖住。 */
export function ring(): boolean {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return false;
  try {
    const ctx = new Ctx();
    // 没碰过页面时浏览器把声音压着：等它放开。放不开（比如页面正在关、声音设备没了）就当这一声没响，
    // 不再往上抛——它只是提示，页面上的「完成」才是准的。
    if (ctx.state === "suspended") void ctx.resume().catch(() => false);
    /** 一个音：极短地起来，四分之一秒内收干净，像铃铛而不是一声电子音。 */
    const strike = (at: number, hz: number, loud: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(loud, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.38);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.4);
    };
    for (let i = 0; i < 3; i += 1) {
      const at = ctx.currentTime + i * 0.6;
      strike(at, 1046.5, 0.18);
      strike(at + 0.08, 1568, 0.11);
    }
    setTimeout(() => void ctx.close(), 2600);
    return true;
  } catch {
    return false;
  }
}
