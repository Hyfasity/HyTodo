// The stickers drawn from my own avatar (docs/ui/mascot.md): the app has a face for the moments it
// would otherwise only have a line of grey text — nothing left to do, nothing ticked yet, a pomodoro
// about to start. They are images in `public/mascot`, not emoji, so that they look the same everywhere.

/** Which one: cheering, a frog medal, running, a marked paper, and one a page — the calendar, the
 * gantt, the days, the habits, the pomodoro — each keeps for itself. */
export type MascotName = "bangbang" | "ding" | "jiayou" | "good" | "calendar" | "gantt" | "gift" | "check" | "tomato" | "dashboard";

export function Mascot({ name, size = 96, className }: { name: MascotName; size?: number; className?: string }) {
  return (
    <img
      className={className ? `mascot ${className}` : "mascot"}
      src={`/mascot/${name}.webp`}
      alt=""
      width={size}
      height={size}
      draggable={false}
      decoding="async"
    />
  );
}
