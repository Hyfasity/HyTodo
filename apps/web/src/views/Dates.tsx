// The days page (docs/ui/dates.md): the birthdays and anniversaries to count down to, and the days
// counted up from — how long someone has been here, how long together. Not tasks: nothing to tick.
// A card a day, in a grid, each on a picture of its own — a pattern in a soft colour, with the number
// in the middle of it, the name above and the day below.

import { ImagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { type CSSProperties, type SyntheticEvent, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { ExtraId } from "../api/types/ExtraId";
import type { FolderColor } from "../api/types/FolderColor";
import type { Mode } from "../api/types/Mode";
import { type Anniversary, type Counted, counted, dayText, ordered } from "../domain/anniversary";
import { type Hex, rgbOf } from "../domain/color";
import { useCommit, useUndo, useView } from "../session";
import { Seg } from "../ui/controls";
import { Icon } from "../ui/icons";
import { useFeedback } from "../ui/feedback";

/** 卡片上的图案：一张自带底色的插画底图，铺满整张卡（docs/ui/dates.md#风格）。 */
type Art =
  | "hearts"
  | "balloons"
  | "cake"
  | "flowers"
  | "leaves"
  | "stars"
  | "confetti"
  | "wedding"
  | "baby"
  | "travel"
  | "graduation"
  | "candy";

/** 做好的那些图案，按表单里的先后排；名字是给人看的两个字。 */
const ARTS: [Art, string][] = [
  ["hearts", "心"],
  ["balloons", "气球"],
  ["cake", "蛋糕"],
  ["flowers", "花"],
  ["leaves", "叶"],
  ["stars", "星空"],
  ["confetti", "庆祝"],
  ["wedding", "婚礼"],
  ["baby", "新生"],
  ["travel", "旅行"],
  ["graduation", "毕业"],
  ["candy", "糖果"],
];

/** 每张图的三支颜色：深的那支写字和数字，浅一点的那支写日期，最浅的做图没加载出来时的底。 */
const ART_INK: Record<Art, [string, string, string]> = {
  hearts: ["#9c4560", "#b76b82", "#f8e7eb"],
  balloons: ["#3f6076", "#6c8b9e", "#e9f0f4"],
  cake: ["#87582a", "#a87b47", "#fbf2e4"],
  flowers: ["#8a4f63", "#a77185", "#f9edf0"],
  leaves: ["#3f5c40", "#64805f", "#ebf1e6"],
  stars: ["#414c6e", "#697592", "#eceef4"],
  confetti: ["#95562f", "#b27a4e", "#fbeee1"],
  wedding: ["#856536", "#a3854f", "#f9f1e1"],
  baby: ["#836322", "#a6853c", "#fcf3da"],
  travel: ["#43645e", "#6a8880", "#edf2ee"],
  graduation: ["#584d7d", "#7d739f", "#f0edf7"],
  candy: ["#9d4f64", "#b9758a", "#fcedf0"],
};

/** 挑了图标就顺手挑一张相配的图：生日配蛋糕，气球配气球。 */
const ART_BY_ICON: Record<string, Art> = {
  "🎂": "cake",
  "🍼": "baby",
  "🐣": "baby",
  "💍": "wedding",
  "❤️": "hearts",
  "🎈": "balloons",
  "🎉": "confetti",
  "🌸": "flowers",
  "💐": "flowers",
  "✈️": "travel",
  "🏖️": "travel",
  "🎓": "graduation",
  "📚": "graduation",
  "⭐": "stars",
  "🌙": "stars",
  "☀️": "candy",
  "🎵": "candy",
  "🍀": "leaves",
  "🏠": "leaves",
  "🎁": "confetti",
};

/** 没挑图案时按底色落一张：老数据只存了颜色，换上新图也就跟着新了。 */
const ART_BY_COLOR: Record<string, Art> = {
  pink: "hearts",
  orange: "confetti",
  amber: "cake",
  green: "leaves",
  blue: "balloons",
  purple: "stars",
};

/** 纯色的几种：和文件夹的颜色同一套，另添两支偏暖的；色相拉开，一排卡片不会糊成一片
 * （docs/ui/dates.md#风格）。 */
const SOLIDS: [Hex, string][] = [
  ["#d94f80", "玫红"],
  ["#e0663f", "砖橙"],
  ["#e0a12f", "琥珀"],
  ["#d8c22f", "柠檬"],
  ["#7a9e3a", "草绿"],
  ["#2f9e6f", "墨绿"],
  ["#0f8fa8", "湖蓝"],
  ["#3978e9", "蓝"],
  ["#6b7ce0", "靛"],
  ["#855bd9", "紫"],
  ["#b4668f", "藕荷"],
  ["#8c5c3a", "棕"],
];

/** 卡片底下那一层：一张图案、一个纯色、一道渐变，或者自己传的一张图。 */
type Bg =
  | { kind: "art"; art: Art }
  | { kind: "solid"; hex: Hex }
  | { kind: "grad"; from: Hex; to: Hex }
  | { kind: "photo"; url: string };

const GRAD = /^grad:(#[0-9a-f]{6}):(#[0-9a-f]{6})$/;

/** 这一张卡用什么底。纯色借 `color` 存它的颜色，渐变和图片直接写进 `art`：`grad:#a:#b`、`photo:<data url>`，
 * 老版本读不懂就按默认的心形画，不会坏（docs/ui/dates.md#风格）。 */
function bgOf(a: Anniversary): Bg {
  const art = a.art ?? "";
  const grad = art.match(GRAD);
  if (grad) return { kind: "grad", from: grad[1] as Hex, to: grad[2] as Hex };
  if (art.startsWith("photo:") && art.length > 6) return { kind: "photo", url: art.slice(6) };
  if (art === "solid") return { kind: "solid", hex: (a.color as Hex) ?? SOLIDS[0][0] };
  return { kind: "art", art: artOf(a) };
}

/** 这个底色有多亮，0–1：写字用白还是用深棕，看它。 */
const brightness = (hex: Hex) => {
  const [r, g, b] = rgbOf(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
};

/** 底色上写字的墨：浅底用深棕，深底用白；下面那行日期淡一点。按**平均**亮度算，不按最亮的那一端：
 * 一道从深到浅的渐变，中间和暗的那半都压着字，取平均才不至于白字压在浅处（docs/ui/dates.md#风格）。 */
const inkOn = (...hexes: Hex[]): CSSProperties => {
  const mean = hexes.reduce((n, hex) => n + brightness(hex), 0) / hexes.length;
  const dark = mean > 0.58;
  return {
    "--dc-ink": dark ? "#3b2a20" : "#ffffff",
    "--dc-ink-soft": dark ? "rgba(59,42,32,.78)" : "rgba(255,255,255,.9)",
    "--dc-shadow": dark ? "0 1px 2px rgba(255,255,255,.6)" : "0 1px 4px rgba(0,0,0,.5)",
  } as CSSProperties;
};

/** 一张卡的三支颜色变量：图没加载出来时底下那层也从它们调，颜色和图案是一家。
 * 图案卡的字**不加阴影**：那层白微光只在笔画边上留一点，字和图是融在一起的一张纸，
 * 加了落影反倒像贴上去的（docs/ui/dates.md#风格）。 */
const toneStyle = (art: Art) => {
  const [ink, soft, tint] = ART_INK[art];
  return { "--dc-ink": ink, "--dc-ink-soft": soft, "--dc-tint": tint, "--dc-shadow": "0 1px 2px rgba(255,255,255,.6)" } as CSSProperties;
};

/** 底色的几支变量，和图案是同一套名字，字和底才接得上。 */
const bgStyle = (bg: Bg): CSSProperties => {
  if (bg.kind === "art") return toneStyle(bg.art);
  if (bg.kind === "photo")
    return { "--dc-ink": "#ffffff", "--dc-ink-soft": "rgba(255,255,255,.86)", "--dc-tint": "#2b2b2b", "--dc-shadow": "0 2px 8px rgba(0,0,0,.55)" } as CSSProperties;
  if (bg.kind === "solid") return { ...inkOn(bg.hex), "--dc-tint": bg.hex } as CSSProperties;
  return { ...inkOn(bg.from, bg.to), "--dc-tint": bg.from } as CSSProperties;
};

const isArt = (name: string | undefined): name is Art => !!name && ARTS.some(([key]) => key === name);

/** 这张卡该用哪一张图：自己挑的 > 图标相配的 > 底色落下的 > 默认。 */
const artOf = (a: { icon?: string; color?: FolderColor; art?: string }): Art => {
  if (isArt(a.art)) return a.art;
  if (a.icon && ART_BY_ICON[a.icon]) return ART_BY_ICON[a.icon];
  if (a.color && ART_BY_COLOR[a.color]) return ART_BY_COLOR[a.color];
  return "hearts";
};

/** What a card shows when no emoji was picked. */
const NO_ICON = "📅";

/** 图可能还没做好，会 404：藏掉它，露出底下那层同色系的底，看起来还是一张彩色的卡。 */
const hideMissing = (e: SyntheticEvent<HTMLImageElement>) => {
  e.currentTarget.style.display = "none";
};

/** 卡片底下那一行：哪一天，每年、农历的也带上。 */
const hintOf = (a: Anniversary, at: Counted, today: string) =>
  at.up
    ? `${dayText(at.date, today)} ${a.mode === "elapsed" ? "起" : "已过"}`
    : [
        dayText(at.date, today),
        at.days === 0 ? "就是今天" : `还有 ${at.days} 天`,
        ...(a.lunar ? ["农历"] : a.yearly ? ["每年"] : []),
      ].join(" · ");

/** The emoji the form offers: the days people count, and the few things that go with them. */
const EMOJIS: [string, string][] = [
  ["🎂", "生日"],
  ["🎁", "礼物"],
  ["💍", "戒指"],
  ["❤️", "心"],
  ["🏠", "家"],
  ["✈️", "旅行"],
  ["🎓", "毕业"],
  ["🌸", "花"],
  ["⭐", "星"],
  ["🎉", "庆祝"],
  ["🍼", "奶瓶"],
  ["🐣", "新生"],
  ["💐", "花束"],
  ["🎈", "气球"],
  ["📚", "书"],
  ["🎵", "音乐"],
  ["🏖️", "海边"],
  ["🌙", "月亮"],
  ["☀️", "阳光"],
  ["🍀", "幸运"],
];

export function Dates() {
  const { board } = useView();
  const commit = useCommit();
  const undo = useUndo();
  const { snack } = useFeedback();
  const today = board.now.today;
  const rows = ordered(board.extrasOf("anniversary"), today);
  /** 正在改的那一条，`"new"` 是新建。 */
  const [editing, setEditing] = useState<Anniversary | "new" | null>(null);

  const save = (a: Anniversary) => {
    const r = commit([{ op: "extra.put", extra: a }]);
    if (!r) return;
    setEditing(null);
    snack({ text: `已记下「${a.title}」`, action: "撤销", onAction: () => undo(r.id) });
  };

  const remove = (a: Anniversary) => {
    const r = commit([{ op: "extra.delete", id: a.id }]);
    if (r) snack({ text: `已删掉「${a.title}」`, action: "撤销", onAction: () => undo(r.id) });
  };

  return (
    <div className="dates">
      <div className="dates-bar">
        <p className="dates-note">生日、纪念日、人生里值得数着的日子。不打勾，也不进日程：就在这儿数着。</p>
        <button type="button" className="gantt-add" onClick={() => setEditing("new")}>
          <Plus size={15} />
          记一个日子
        </button>
      </div>

      {editing && (
        <Form value={editing === "new" ? null : editing} onCancel={() => setEditing(null)} onSave={save} />
      )}

      {!rows.length && !editing && (
        <p className="empty">还没有记下日子。点「记一个日子」，写下生日或在一起的那天，它会自己数。</p>
      )}

      {/* 倒数和正数分成两块：一个是一直在等的那个日子，一个是从那天起数到了哪儿
          （docs/ui/dates.md#两块）。 */}
      {([["countdown", "倒数日"], ["elapsed", "正数"]] as const).map(([mode, title]) => {
        const group = rows.filter(({ a }) => (a.mode === "elapsed" ? mode === "elapsed" : mode === "countdown"));
        if (!group.length) return null;
        return (
          <section key={mode} className="date-group">
            <h2 className="group-title">{title}</h2>
            <ul className="date-list">
              {group.map(({ a, at }) => {
                const bg = bgOf(a);
                return (
                  <li key={a.id} className={`date-card ${bg.kind}${at.up ? " up" : ""}`} style={bgStyle(bg)}>
                    {/* 整张卡就是一张画：底铺满，字压在正中。 */}
                    <button type="button" className="date-open" onClick={() => setEditing(a)} title="改一改">
                      <CardBg bg={bg} />
                      <span className="date-scrim" />
                      <span className="date-body">
                        <span className="date-head">
                          <span className="date-icon" aria-hidden>
                            {a.icon || NO_ICON}
                          </span>
                          <span className="date-title">{a.title}</span>
                        </span>
                        <span className="date-days">{at.days}</span>
                        <span className="date-hint">{hintOf(a, at, today)}</span>
                      </span>
                    </button>
                    <span className="date-acts">
                      <button type="button" className="date-act" aria-label={`改「${a.title}」`} title="改一改" onClick={() => setEditing(a)}>
                        <Icon of={Pencil} size={14} />
                      </button>
                      <button type="button" className="date-act del" aria-label={`删掉「${a.title}」`} title="删掉" onClick={() => remove(a)}>
                        <Icon of={Trash2} size={14} />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** 一张卡的底：图案铺一张画，纯色和渐变铺一层色，自己的照片铺那张照片。 */
function CardBg({ bg }: { bg: Bg }) {
  if (bg.kind === "art") return <Art art={bg.art} />;
  if (bg.kind === "photo") return <img className="date-photo" src={bg.url} alt="" draggable={false} />;
  // 纯色不是一块死板的色：左上像有光照上去，右下有一点暗，中间还是这一支颜色——同一种纸，
  // 只是被灯照过（docs/ui/dates.md#风格）。
  const background =
    bg.kind === "solid"
      ? `radial-gradient(120% 88% at 26% 10%, rgba(255, 255, 255, .42), rgba(255, 255, 255, 0) 58%), ` +
        `radial-gradient(130% 100% at 86% 108%, rgba(0, 0, 0, .26), rgba(0, 0, 0, 0) 64%), ${bg.hex}`
      : `linear-gradient(135deg, ${bg.from}, ${bg.to})`;
  return <span className="date-bg" style={{ background }} aria-hidden />;
}

/** 自己的照片压到长边 720、七成质量：一张几十 KB，跟着同步走也拖不垮。 */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.72);
}

/** 写一个日子的样子：名字、哪一天、倒数还是正数，以及卡片上的图标和背景。 */
function Form({ value, onCancel, onSave }: { value: Anniversary | null; onCancel(): void; onSave(a: Anniversary): void }) {
  const { board } = useView();
  const { snack } = useFeedback();
  const today = board.now.today;
  const [title, setTitle] = useState(value?.title ?? "");
  const [day, setDay] = useState(value?.day ?? today);
  const [mode, setMode] = useState<Mode>(value?.mode ?? "countdown");
  const [yearly, setYearly] = useState(value?.yearly ?? true);
  const [lunar, setLunar] = useState(value?.lunar ?? false);
  const [icon, setIcon] = useState(value?.icon ?? "");
  // 背景：跟着图标走、挑一张图案、一个纯色、一道渐变，或者自己的一张照片。开表单时按存着的那个复原。
  const kept = value ? bgOf(value) : null;
  const [look, setLook] = useState<"auto" | "art" | "solid" | "grad" | "photo">(
    kept?.kind === "photo" ? "photo" : kept?.kind === "solid" ? "solid" : kept?.kind === "grad" ? "grad" : kept?.kind === "art" && value?.art ? "art" : "auto",
  );
  // 挑过的那张图；没挑就跟着图标走，再没有就跟着底色走——和列表里那张卡是同一套规矩。
  const [art, setArt] = useState<string>(value?.art && ARTS.some(([key]) => key === value.art) ? value.art : "");
  const [solid, setSolid] = useState<Hex>((kept?.kind === "solid" ? kept.hex : SOLIDS[0][0]));
  const [gradFrom, setGradFrom] = useState<Hex>(kept?.kind === "grad" ? kept.from : SOLIDS[7][0]);
  const [gradTo, setGradTo] = useState<Hex>(kept?.kind === "grad" ? kept.to : SOLIDS[0][0]);
  const [photo, setPhoto] = useState<string>(kept?.kind === "photo" ? kept.url : "");
  const file = useRef<HTMLInputElement>(null);
  // 表单现在的样子：保存和旁边那张预览卡都用它，省得两处各写一遍，走着走着就岔了。
  const artField =
    look === "photo" ? (photo ? `photo:${photo}` : "") : look === "grad" ? `grad:${gradFrom}:${gradTo}` : look === "solid" ? "solid" : look === "art" ? art : "";
  const draft: Anniversary = {
    kind: "anniversary",
    id: value?.id ?? "",
    title: title.trim(),
    day,
    yearly: mode === "elapsed" ? false : yearly,
    lunar: mode === "elapsed" ? false : lunar,
    mode,
    note: value?.note ?? "",
    ...(icon && { icon }),
    ...(look === "solid" ? { color: solid } : value?.color ? { color: value.color } : {}),
    ...(artField && { art: artField }),
  };
  const bg = bgOf(draft);
  // 预览上的天数跟着表单里的日期走：改哪一天，数字立刻就是那一天的天数。
  const at: Counted = day ? counted(draft, today) : { days: 0, up: false, date: today };

  const upload = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      setPhoto(await shrink(picked));
      setLook("photo");
    } catch {
      snack("这张图片读不出来，换一张试试");
    }
  };

  return (
    <form
      className="gantt-new date-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim() || !day) return;
        onSave({ ...draft, id: value?.id ?? (uuidv7() as ExtraId) });
      }}
    >
      <label>
        <span>叫什么</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：宝宝出生" autoFocus />
      </label>
      <label>
        <span>哪一天</span>
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      </label>
      <label>
        <span>怎么数</span>
        <Seg label="怎么数" items={[["countdown", "倒数"], ["elapsed", "正数"]]} value={mode} onChange={(v) => setMode(v as Mode)} small />
      </label>
      {mode === "countdown" && (
        <label className="date-checks">
          <span>重复</span>
          <span>
            <label>
              <input type="checkbox" checked={yearly} onChange={(e) => setYearly(e.target.checked)} />
              每年一次
            </label>
            {yearly && (
              <label>
                <input type="checkbox" checked={lunar} onChange={(e) => setLunar(e.target.checked)} />
                按农历
              </label>
            )}
          </span>
        </label>
      )}
      <div className="date-look">
        <span>图标</span>
        <div className="emoji-strip" role="group" aria-label="图标">
          {EMOJIS.map(([face, name]) => (
            <button
              key={face}
              type="button"
              className="emoji-chip"
              aria-label={name}
              aria-pressed={icon === face}
              title={name}
              // 再点一下就是不用它，回到默认的那个。
              onClick={() => setIcon(icon === face ? "" : face)}
            >
              {face}
            </button>
          ))}
        </div>
      </div>
      <div className="date-look date-art-row">
        <span>背景</span>
        <div className="art-strip" role="group" aria-label="背景">
          {/* 「自动」：不指定，换图标就换画，老数据存着的颜色也接得住。 */}
          <button type="button" className="art-chip auto" aria-pressed={look === "auto"} onClick={() => setLook("auto")} title="跟着图标走">
            自动
          </button>
          {ARTS.map(([key, name]) => (
            <button
              key={key}
              type="button"
              className="art-chip"
              aria-pressed={look === "art" && art === key}
              title={name}
              aria-label={name}
              onClick={() => (setLook("art"), setArt(key))}
            >
              <img src={`/dates/${key}.webp`} alt="" decoding="async" draggable={false} onError={hideMissing} />
            </button>
          ))}
          <button type="button" className="art-chip word" aria-pressed={look === "solid"} onClick={() => setLook("solid")}>
            纯色
          </button>
          <button type="button" className="art-chip word" aria-pressed={look === "grad"} onClick={() => setLook("grad")}>
            渐变
          </button>
          <button type="button" className="art-chip word" aria-pressed={look === "photo"} onClick={() => file.current?.click()}>
            <Icon of={ImagePlus} size={13} />
            图片
          </button>
        </div>
      </div>
      {look === "solid" && (
        <div className="date-look">
          <span>颜色</span>
          <div className="tone-strip" role="group" aria-label="背景颜色">
            {SOLIDS.map(([hex, name]) => (
              <button key={hex} type="button" className="tone-chip" style={{ background: hex }} aria-label={name} title={name} aria-pressed={solid === hex} onClick={() => setSolid(hex)} />
            ))}
          </div>
        </div>
      )}
      {look === "grad" && (
        <>
          <div className="date-look">
            <span>起色</span>
            <div className="tone-strip" role="group" aria-label="渐变的起色">
              {SOLIDS.map(([hex, name]) => (
                <button key={hex} type="button" className="tone-chip" style={{ background: hex }} aria-label={name} title={name} aria-pressed={gradFrom === hex} onClick={() => setGradFrom(hex)} />
              ))}
            </div>
          </div>
          <div className="date-look">
            <span>末色</span>
            <div className="tone-strip" role="group" aria-label="渐变的末色">
              {SOLIDS.map(([hex, name]) => (
                <button key={hex} type="button" className="tone-chip" style={{ background: hex }} aria-label={name} title={name} aria-pressed={gradTo === hex} onClick={() => setGradTo(hex)} />
              ))}
            </div>
          </div>
        </>
      )}
      <div className="date-look date-peek-row">
        <span>预览</span>
        <Peek icon={icon} bg={bg} at={at} title={draft.title} hint={day ? hintOf(draft, at, today) : ""} />
      </div>
      {/* 自己的照片：选一张就压好存进来，不用先提交。 */}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      <button type="submit" className="gantt-add" disabled={!title.trim()}>
        {value ? "改好" : "记下"}
      </button>
      <button type="button" className="gantt-cancel" onClick={onCancel}>
        取消
      </button>
      <p>{mode === "elapsed" ? "从这一天起，一天一天往上数：已经出生多少天、在一起多久。" : "到下一次还有多少天；过了的那天会在日历上标出来。"}</p>
    </form>
  );
}

/** 铺满整张卡的那张画。 */
function Art({ art }: { art: Art }) {
  return (
    <img
      // 换了图案就是另一张图：key 跟着换，藏起来的旧图不会挡住新图。
      key={art}
      className="date-photo"
      src={`/dates/${art}.webp`}
      alt=""
      decoding="async"
      draggable={false}
      onError={hideMissing}
    />
  );
}

/** 表单里的预览卡：跟列表里的卡片同一套类名和变量，只是小一号，还没提交就看得到样子。 */
function Peek({ icon, bg, at, title, hint }: { icon: string; bg: Bg; at: Counted; title: string; hint: string }) {
  return (
    <div className={`date-card date-peek ${bg.kind}${at.up ? " up" : ""}`} style={bgStyle(bg)} aria-hidden>
      <CardBg bg={bg} />
      <span className="date-scrim" />
      <span className="date-body">
        <span className="date-head">
          <span className="date-icon">{icon || NO_ICON}</span>
          {title && <span className="date-title">{title}</span>}
        </span>
        <span className="date-days">{at.days}</span>
        <span className="date-hint">{hint}</span>
      </span>
    </div>
  );
}
