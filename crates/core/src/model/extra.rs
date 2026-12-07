//! The things that are not tasks: the days to count down to or count up from, habits and their
//! check-ins, and the focus sessions of the pomodoro (docs/design/extras.md). One shape for all of
//! them, told apart by `kind`, so that one table and one pair of operations carry the lot.

use super::{Date, Description, ExtraId, FolderColor, SortKey, TaskId, Title};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// One of the user's own extras, private to them: never in a shared folder, never a task.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum Extra {
    /// A day worth counting down to, or up from (docs/ui/dates.md): a birthday, an anniversary, the
    /// day someone was born. Not a task: nothing to tick, nothing to finish.
    Anniversary {
        id: ExtraId,
        title: Title,
        /// The day itself, as it first was: a birthday counts from this one every year.
        day: Date,
        /// Counting down to the day again each year. Counting up is always from one day.
        #[serde(default = "yes")]
        yearly: bool,
        /// The day is a lunar one, so it comes round on a different day each year.
        #[serde(default)]
        lunar: bool,
        /// `countdown` to the next time it comes, `elapsed` for how long it has been
        /// (docs/ui/dates.md).
        #[serde(default)]
        mode: Mode,
        #[serde(default)]
        note: Description,
        /// The emoji drawn on the card, one of the few the page offers (docs/ui/dates.md); none for the
        /// one it falls back to.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        icon: Option<String>,
        /// The card's colour, from the presets a folder has; none for the theme's own. Older rows have
        /// neither field, and are read as having none.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        color: Option<FolderColor>,
        /// The card's picture, one of the patterns the page offers (docs/ui/dates.md#风格); none for the
        /// one its icon, or else its colour, picks. A name this version does not know reads as none.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        art: Option<String>,
    },
    /// Something to do every day, or most days: ticked off on the days it is done, never finished.
    Habit {
        id: ExtraId,
        title: Title,
        #[serde(default)]
        color: Option<FolderColor>,
        sort_key: SortKey,
        /// Put away, with its check-ins kept.
        #[serde(default)]
        archived: bool,
        /// 关联的几件事：这几件在哪天做完，那天就顺手给它打上勾（docs/design/extras.md#习惯）。任务删掉
        /// 以后这里留着的 id 找不到东西，不算数。
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        #[ts(as = "Option<Vec<TaskId>>", optional)]
        task_ids: Vec<TaskId>,
    },
    /// A day a habit was done.
    HabitCheck { id: ExtraId, habit_id: ExtraId, day: Date },
    /// One stretch of focus, as the pomodoro counts it (docs/ui/focus.md).
    Focus {
        id: ExtraId,
        /// What was being worked on, where it is one of the tasks.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        task_id: Option<TaskId>,
        /// The moment it began, in milliseconds since 1970, on the device that ran it.
        started_at: i64,
        /// How long it ran, in minutes: the length set, not the time spent to the second.
        minutes: i64,
        /// What it was, written down as it ran: for the figures the farm and the statistics are made
        /// of, where the task it was for is gone or was never one (docs/ui/focus.md#数据).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        label: Option<String>,
    },
}

/// Which way an anniversary is counted (docs/ui/dates.md#重要日期).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Mode {
    /// The days left until it comes round again.
    #[default]
    Countdown,
    /// The days since it was, counted up.
    Elapsed,
}

fn yes() -> bool {
    true
}

impl Extra {
    pub fn id(&self) -> ExtraId {
        match self {
            Self::Anniversary { id, .. } | Self::Habit { id, .. } | Self::HabitCheck { id, .. } | Self::Focus { id, .. } => *id,
        }
    }

    /// What it is, as the `kind` column has it.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Anniversary { .. } => "anniversary",
            Self::Habit { .. } => "habit",
            Self::HabitCheck { .. } => "habit_check",
            Self::Focus { .. } => "focus",
        }
    }
}
