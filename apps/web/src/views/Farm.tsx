// The field (docs/ui/focus.md): a week laid out like a calendar — seven square plots of earth, one for
// each day, the earth deeper the more pomodoros that day held. The plots themselves are flat squares
// seen straight on; only the tomatoes lean a little, small and far at the top, larger and near at the
// bottom, so the day reads as a harvest rather than a row of red dots.

import { useState } from "react";
import type { CSSProperties } from "react";
import { dateOfDay, dayNumber } from "../domain/anniversary";
import { isoDate } from "../domain/dates";
import { useView } from "../session";

const pad = (n: number) => String(n).padStart(2, "0");

/** 一周的星期，周一起头和月历的排法一致。 */
const DOW = ["一", "二", "三", "四", "五", "六", "日"];

/** 土色：一天种得越多越深，空的一天只留薄薄一层，1–2 个 18%，3–4 个 26%，5 个以上 34%。 */
const soil = (n: number) => (n === 0 ? 10 : n <= 2 ? 18 : n <= 4 ? 26 : 34);

/**
 * 一株苗挂几颗果，图上就是几颗（`plant-1`…`plant-4`，见 /farm）：一格里画出来的果子加起来，
 * 正好是右下角那个数，不会多一颗也不会少一颗。
 */
const PLANTS: Record<number, string> = { 1: "plant-1", 2: "plant-2", 3: "plant-3", 4: "plant-4" };

/** 一格画得下的最多十二颗：三株，每株四颗；再多就写“12+”。 */
const MOST = 12;

/**
 * `n` 的两种分法：先把四颗的株装满（五颗是 4+1），或者尽量分匀（五颗是 3+2）。两种果子加起来都是
 * `n`，每天按日期挑一种，看着才有变化。
 */
function splitsOf(n: number): number[][] {
  const greedy: number[] = [];
  for (let left = n; left > 0; left -= Math.min(4, left)) greedy.push(Math.min(4, left));
  const parts = Math.ceil(n / 4);
  const even = Array.from({ length: parts }, (_, i) => Math.floor(n / parts) + (i < n % parts ? 1 : 0));
  return [greedy, even];
}

/**
 * 每块地里的落点：株数定了，位置、占多宽也定了，只在这个范围里抖一点点，免得每次打开都像重新播过种。
 * 一株占得最宽，两株次之，三株最窄——种得少，那几颗才看得清；靠上的小一点、靠下的大一点，田才有远近。
 */
const LAYOUT: Record<number, { x: number; y: number; w: number; r: number; k: number }[]> = {
  1: [{ x: 48, y: 52, w: 50, r: -3, k: 1.0 }],
  2: [
    { x: 32, y: 58, w: 35, r: -5, k: 0.97 },
    { x: 68, y: 62, w: 35, r: 4, k: 1.03 },
  ],
  3: [
    { x: 24, y: 61, w: 26, r: -6, k: 0.94 },
    { x: 50, y: 52, w: 26, r: 2, k: 0.86 },
    { x: 76, y: 63, w: 26, r: 6, k: 1.0 },
  ],
};

/** 一个日子一个数：同一格里的株每次画出来都一样，不闪、不乱跳。 */
const hash = (text: string) => {
  let h = 7;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
};

/**
 * 一块地里的一批番茄：按收成分几株、每株挂几颗，每株再歪一点、翻个面——株数是种子，果子加起来是收成。
 */
function Plants({ n, day }: { n: number; day: string }) {
  const seed = hash(day);
  const splits = splitsOf(Math.min(n, MOST));
  const counts = splits[seed % splits.length];
  return (
    <>
      {counts.map((fruits, i) => {
        const spot = LAYOUT[counts.length][i];
        const tilt = spot.r + (((seed >> (i * 2)) % 5) - 2);
        const flip = (seed >> (i + 1)) % 2 === 0 ? 1 : -1;
        return (
          <span
            key={i}
            className="farm-plant"
            style={
              {
                "--x": `${spot.x}%`,
                "--y": `${spot.y}%`,
                "--w": `${spot.w + ((seed >> (i + 3)) % 3) - 1}%`,
                "--r": `${tilt}deg`,
                "--k": spot.k,
                "--flip": flip,
                "--i": i,
              } as CSSProperties
            }
          >
            <img
              src={`/farm/${PLANTS[fruits]}.webp`}
              alt=""
              draggable={false}
              // 图还没做好就藏掉，露出底下那一小撮绿：地还是那块地。
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          </span>
        );
      })}
      <b className="farm-more">{n > MOST ? `${MOST}+` : `${n} 个`}</b>
    </>
  );
}

/**
 * 一周的田：七块方格的土，一块一天，格子里直接放那天收了几颗番茄。`seed` 是现在看的那天，`count` 是
 * 那天的收成；别的日子这里按专注记录自己数，不必让番茄钟页多递一份数据过来。
 */
export function Farm({ count, seed }: { count: number; seed: string }) {
  const { board } = useView();
  const today = board.now.today;

  const counts = new Map<string, number>();
  for (const f of board.extrasOf("focus")) {
    const date = isoDate(new Date(f.started_at));
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  const harvest = (date: string) => (date === seed ? count : counts.get(date) ?? 0);

  /** 往前翻了几周；换了一天看就回到当周，所以只记住是哪一天起翻的。 */
  const [moved, setMoved] = useState({ from: seed, weeks: 0 });
  const weeks = moved.from === seed ? moved.weeks : 0;
  /** 点中的那天，只当选中态用；点回别处不在这周的日子就落回 `seed`。 */
  const [picked, setPicked] = useState<string | null>(null);

  const monday = dayNumber(seed) - ((new Date(seed + "T00:00:00").getDay() + 6) % 7) + weeks * 7;
  const days = Array.from({ length: 7 }, (_, i) => dateOfDay(monday + i));
  const chosen = picked && days.includes(picked) ? picked : seed;
  const md = (date: string) => `${Number(date.slice(5, 7))}/${date.slice(8, 10)}`;

  return (
    <div className="farm">
      <div className="farm-bar">
        <button type="button" className="farm-nav" aria-label="上一周" onClick={() => setMoved({ from: seed, weeks: weeks - 1 })}>
          ‹
        </button>
        <span className="farm-range">
          {md(days[0])} – {md(days[6])}
        </span>
        <button type="button" className="farm-nav" aria-label="下一周" onClick={() => setMoved({ from: seed, weeks: weeks + 1 })}>
          ›
        </button>
      </div>

      <div className="farm-plots">
        {days.map((date, i) => {
          const n = harvest(date);
          const classes = ["farm-plot", n > 0 && "grown", date === today && "today"].filter(Boolean).join(" ");
          return (
            <div className="farm-day" key={date}>
              <button
                type="button"
                className={classes}
                style={{ "--soil": `${soil(n)}%` } as CSSProperties}
                aria-pressed={date === chosen}
                aria-label={`${Number(date.slice(5, 7))}月${Number(date.slice(8))}日，${n} 个番茄`}
                // 空的一天只是薄薄一层土，不拿来点。
                onClick={() => n > 0 && setPicked(date)}
              >
                <span className="farm-date">{Number(date.slice(8))}</span>
                {n > 0 ? <Plants n={n} day={date} /> : <span className="farm-dot">·</span>}
              </button>
              <span className="farm-dow">{DOW[i]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 当月的小月历：一格一天，颜色深浅是那天种下的番茄数，点一格就把田切到那天。数据是专注记录按当地
 * 日期归好的结果，这里只管画。
 */
export function FarmMonth({
  today,
  day,
  counts,
  onPick,
}: {
  today: string;
  day: string;
  counts: Map<string, number>;
  onPick: (date: string) => void;
}) {
  const [y, m] = today.split("-").map(Number);
  // 周一开头的排法，和习惯页的一周一致。
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const length = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`),
  ];
  while (cells.length % 7) cells.push(null);

  return (
    <div className="farm-month">
      {["一", "二", "三", "四", "五", "六", "日"].map((w) => (
        <span key={w} className="farm-week">
          {w}
        </span>
      ))}
      {cells.map((date, i) => {
        if (!date) return <span key={`blank${i}`} />;
        const n = counts.get(date) ?? 0;
        const classes = ["farm-cell", date === today && "today", date === day && "on", n > 0 && "grown"].filter(Boolean).join(" ");
        return (
          <button
            key={date}
            type="button"
            className={classes}
            // 还没到的日子没有收成，不必点。
            disabled={date > today}
            aria-pressed={date === day}
            aria-label={`${Number(date.slice(5, 7))}月${Number(date.slice(8))}日，${n} 个番茄`}
            style={{ "--soil": `${soil(n)}%` } as CSSProperties}
            onClick={() => onPick(date)}
          >
            {Number(date.slice(8))}
          </button>
        );
      })}
    </div>
  );
}
