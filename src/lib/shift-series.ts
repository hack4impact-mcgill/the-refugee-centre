import "server-only";

import {
  Prisma,
  type RecurringShift,
  type Shift,
} from "@/generated/prisma/client";
import { Temporal } from "temporal-polyfill";
import { ACTIVE_STATUSES } from "@/lib/assignments";
import { prisma } from "@/lib/prisma";
import {
  clockTimes,
  endDateProblem,
  fromDbDate,
  plainDateOf,
  seriesDates,
  timesOnDate,
  TIME_ZONE,
  toDbDate,
} from "@/lib/recurrence";
import type { Recurrence, SeriesScope, ShiftFields } from "@/lib/schemas/shift";

/**
 * Creating, editing and deleting shifts, including repeating ones. A series is
 * one `recurring_shifts` row holding the rule, plus a full `shifts` row for
 * every date, each pointing back to it through `recurrence_id`.
 */

type Tx = Prisma.TransactionClient;

/**
 * A request that can't be applied, e.g. an unknown position or an end date
 * too far out (a 400)
 */
export class InvalidShiftError extends Error {}

/**
 * Throws an `InvalidShiftError` when `positionId` isn't a position, rather than
 * letting the foreign key fail the write (a 500).
 */
async function checkPosition(tx: Tx, positionId: string) {
  const position = await tx.position.findUnique({
    where: { id: positionId },
    select: { id: true },
  });
  if (!position) throw new InvalidShiftError("That position doesn't exist.");
}

/**
 * Throws an `InvalidShiftError` when any of `volunteerIds` isn't a volunteer,
 * rather than letting the foreign key fail the write (a 500).
 */
async function checkVolunteers(tx: Tx, volunteerIds: string[]) {
  if (!volunteerIds.length) return;
  const found = await tx.volunteer.count({
    where: { id: { in: volunteerIds } },
  });
  if (found !== volunteerIds.length) {
    throw new InvalidShiftError("Some of those volunteers don't exist.");
  }
}

/**
 * An edit that would remove shifts volunteers were offered, sent without
 * `confirmed`. Thrown inside the transaction, so nothing is saved.
 */
export class ConfirmationRequiredError extends Error {
  constructor(readonly affectedVolunteers: number) {
    super("This change removes shifts that were offered to volunteers.");
  }
}

/** How many volunteers were offered any of the shifts `where` matches */
async function offeredVolunteers(tx: Tx, where: Prisma.ShiftWhereInput) {
  const offers = await tx.shiftAssignment.findMany({
    where: { shift: where },
    distinct: ["volunteerId"],
    select: { volunteerId: true },
  });
  return offers.length;
}

/**
 * Deletes the shifts `where` matches, with their offers, as a side effect of
 * an edit. Unless `confirmed`, refuses when any of them was offered to
 * someone, since the edit doesn't say those shifts are going away.
 */
async function removeShifts(
  tx: Tx,
  where: Prisma.ShiftWhereInput,
  confirmed: boolean,
) {
  if (!confirmed) {
    const affected = await offeredVolunteers(tx, where);
    if (affected > 0) throw new ConfirmationRequiredError(affected);
  }
  await tx.shift.deleteMany({ where });
}

/** What the API returns for each shift */
export const shiftInclude = {
  position: { select: { id: true, name: true } },
  recurrence: true,
} satisfies Prisma.ShiftInclude;

/** The columns each shift in a series has its own copy of */
function fieldsOf(shift: Shift): ShiftFields {
  return {
    positionId: shift.positionId,
    startTime: shift.startTime,
    endTime: shift.endTime,
    allDay: shift.allDay,
    location: shift.location,
    address: shift.address,
    requiredLanguages: shift.requiredLanguages,
    preferredLanguages: shift.preferredLanguages,
    volunteersNeeded: shift.volunteersNeeded,
    notes: shift.notes,
  };
}

/** The date a shift falls on, the day before */
function dayBefore(shift: Shift) {
  return toDbDate(plainDateOf(shift.startTime).subtract({ days: 1 }));
}

/** The series columns for `rule`, with its first shift on `first` */
function ruleData(rule: Recurrence, first: Temporal.PlainDate) {
  return {
    frequency: rule.frequency,
    interval: rule.interval,
    byWeekday: rule.frequency === "Weekly" ? rule.byWeekday : [],
    startDate: toDbDate(first),
    endDate: toDbDate(rule.endDate),
  };
}

/** Copies of `template` on each of `dates`, at the same time of day */
async function copyShift(
  tx: Tx,
  template: Shift,
  dates: Temporal.PlainDate[],
  recurrenceId: string,
) {
  if (!dates.length) return;
  const fields = fieldsOf(template);
  await tx.shift.createMany({
    data: dates.map((date) => ({
      ...fields,
      ...timesOnDate(fields, date),
      recurrenceId,
    })),
  });
}

/**
 * Saves `rule` as a new series starting from `anchor` (already saved), and
 * creates a copy of `anchor` for each of the rule's later dates. Returns the
 * series' id.
 */
async function startSeries(tx: Tx, anchor: Shift, rule: Recurrence) {
  const first = plainDateOf(anchor.startTime);
  const problem = endDateProblem(first, rule.endDate);
  if (problem) throw new InvalidShiftError(problem);

  const series = await tx.recurringShift.create({
    data: ruleData(rule, first),
  });
  await tx.shift.update({
    where: { id: anchor.id },
    data: { recurrenceId: series.id },
  });
  await copyShift(tx, anchor, seriesDates(first, rule).slice(1), series.id);
  return series.id;
}

/**
 * Creates a shift, and the rest of its series when `rule` is given. The
 * `volunteerIds` are assigned to every shift created, as ASSIGNED (no offer
 * email sent yet). When they outnumber the preferred number of volunteers,
 * the number is raised to match, as assigning does.
 */
export function createShift(
  fields: ShiftFields,
  rule?: Recurrence,
  volunteerIds: string[] = [],
) {
  return prisma.$transaction(async (tx) => {
    await checkPosition(tx, fields.positionId);
    await checkVolunteers(tx, volunteerIds);
    const shift = await tx.shift.create({
      data: {
        ...fields,
        volunteersNeeded: Math.max(
          fields.volunteersNeeded,
          volunteerIds.length,
        ),
      },
    });
    const recurrenceId = rule && (await startSeries(tx, shift, rule));

    if (volunteerIds.length) {
      const shifts = recurrenceId
        ? await tx.shift.findMany({
            where: { recurrenceId },
            select: { id: true },
          })
        : [shift];
      await tx.shiftAssignment.createMany({
        data: shifts.flatMap(({ id: shiftId }) =>
          volunteerIds.map((volunteerId) => ({
            shiftId,
            volunteerId,
            status: "ASSIGNED" as const,
          })),
        ),
      });
    }

    return tx.shift.findUniqueOrThrow({
      where: { id: shift.id },
      include: shiftInclude,
    });
  });
}

/**
 * Copies an edit of `current` onto the shifts with `ids`. Only the fields the
 * edit changed are copied, so the others keep their own differences (e.g. one
 * date needing more volunteers). A new time of day moves each shift to that
 * time on its own date. The shifts are updated in place, so they keep their
 * ids and anything linked to them.
 */
async function applyEdit(
  tx: Tx,
  current: Shift,
  fields: ShiftFields,
  ids: string[],
) {
  if (!ids.length) return;

  const { startTime, endTime, ...shared } = fields;
  const before: Record<string, unknown> = fieldsOf(current);
  const changed = Object.fromEntries(
    Object.entries(shared).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key]),
    ),
  ) as Partial<typeof shared>;
  if (Object.keys(changed).length) {
    await tx.shift.updateMany({ where: { id: { in: ids } }, data: changed });
  }

  const next = clockTimes({ startTime, endTime });
  const previous = clockTimes(current);
  if (
    next.start !== previous.start ||
    next.end !== previous.end ||
    next.days !== previous.days
  ) {
    // One statement for all of them. The right-hand sides all read the row's
    // old start_time, so each shift keeps its own date.
    await tx.$executeRaw`
      UPDATE shifts SET
        start_time = ((start_time AT TIME ZONE ${TIME_ZONE})::date
          + ${next.start}::time) AT TIME ZONE ${TIME_ZONE},
        end_time = ((start_time AT TIME ZONE ${TIME_ZONE})::date
          + ${next.days}::int + ${next.end}::time) AT TIME ZONE ${TIME_ZONE}
      WHERE id = ANY(${ids}::uuid[])`;
  }
}

/**
 * Applies an edit of `current` to the other shifts in `scope` too. Returns
 * `current` as edited.
 */
async function updateSeries(
  tx: Tx,
  current: Shift,
  series: RecurringShift,
  fields: ShiftFields,
  scope: "following" | "all",
) {
  const others = await tx.shift.findMany({
    where: {
      recurrenceId: series.id,
      id: { not: current.id },
      ...(scope === "following" && { startTime: { gte: current.startTime } }),
    },
    select: { id: true },
  });
  await applyEdit(
    tx,
    current,
    fields,
    others.map((shift) => shift.id),
  );
  return tx.shift.update({ where: { id: current.id }, data: fields });
}

/** Whether `rule` repeats the same way as `series`, ignoring the end date */
function sameRepeat(series: RecurringShift, rule: Recurrence) {
  const weekdays = (days: number[]) => [...new Set(days)].sort().join();
  return (
    series.frequency === rule.frequency &&
    series.interval === rule.interval &&
    (rule.frequency !== "Weekly" ||
      weekdays(series.byWeekday) === weekdays(rule.byWeekday))
  );
}

/**
 * Moves a series' end date without touching the shifts before it: an earlier
 * date deletes the shifts after it, a later one adds shifts for the rule's
 * dates after the old end date. The new shifts are copies of `edited`, the
 * shift the change was made from (with its edit applied), so they look like
 * the shift the user had open rather than whichever shift happens to be last.
 */
async function changeEndDate(
  tx: Tx,
  series: RecurringShift,
  edited: Shift,
  endDate: string,
  confirmed: boolean,
) {
  const start = fromDbDate(series.startDate);
  const problem =
    endDateProblem(start, endDate) ??
    endDateProblem(plainDateOf(edited.startTime), endDate);
  if (problem) throw new InvalidShiftError(problem);

  const oldEnd = fromDbDate(series.endDate);
  const newEnd = fromDbDate(endDate);
  const dayAfter = (date: Temporal.PlainDate) =>
    new Date(
      date.add({ days: 1 }).toZonedDateTime(TIME_ZONE).epochMilliseconds,
    );

  if (Temporal.PlainDate.compare(newEnd, oldEnd) < 0) {
    await removeShifts(
      tx,
      {
        recurrenceId: series.id,
        id: { not: edited.id },
        startTime: { gte: dayAfter(newEnd) },
      },
      confirmed,
    );
  } else if (Temporal.PlainDate.compare(newEnd, oldEnd) > 0) {
    const dates = seriesDates(start, {
      frequency: series.frequency,
      interval: series.interval,
      byWeekday: series.byWeekday,
      endDate,
    }).filter((date) => Temporal.PlainDate.compare(date, oldEnd) > 0);
    await copyShift(tx, edited, dates, series.id);
  }

  await tx.recurringShift.update({
    where: { id: series.id },
    data: { endDate: toDbDate(newEnd) },
  });
}

/**
 * Changes how `current` repeats: starts a series from a one-off shift, or
 * changes the rule from this shift on ("following"). A new end date only adds
 * or removes shifts at the end (see `changeEndDate`), and is the only rule
 * change "all" accepts (see `scopeProblem`). Otherwise, "following" from a
 * later shift splits it into a new series.
 *
 * Shifts already on one of the new rule's dates are kept and edited in place
 * (see `applyEdit`), so they keep their ids. Shifts on dates the rule no
 * longer includes are deleted, and dates without a shift get a copy of the
 * shift the rule starts from. A null rule leaves the anchor as a one-off shift.
 * Returns the anchor's id.
 */
async function changeRule(
  tx: Tx,
  current: Shift & { recurrence: RecurringShift | null },
  fields: ShiftFields,
  scope: SeriesScope,
  rule: Recurrence | null,
  confirmed: boolean,
) {
  const series = current.recurrence;
  if (!series) {
    const shift = await tx.shift.update({
      where: { id: current.id },
      data: fields,
    });
    if (rule) await startSeries(tx, shift, rule);
    return shift.id;
  }

  // Already refused by `scopeProblem`; narrows `scope` for TypeScript.
  if (scope === "this") {
    throw new InvalidShiftError(
      "Changing how shifts repeat applies to this and following shifts, or all of them.",
    );
  }

  // Only the end date changed: the existing shifts stay as they are (apart
  // from the edit), and shifts are only added or removed at the end.
  if (rule && sameRepeat(series, rule)) {
    const edited = await updateSeries(tx, current, series, fields, scope);
    await changeEndDate(tx, series, edited, rule.endDate, confirmed);
    return current.id;
  }

  const first = await tx.shift.findFirstOrThrow({
    where: { recurrenceId: series.id },
    orderBy: { startTime: "asc" },
  });
  // The shift the new rule starts from. When it isn't the edited shift (the
  // first one, for "all"), it keeps its own date like the other shifts.
  const anchor = scope === "all" ? first : current;
  const anchorDate = plainDateOf(
    anchor.id === current.id ? fields.startTime : anchor.startTime,
  );
  if (rule) {
    const problem = endDateProblem(anchorDate, rule.endDate);
    if (problem) throw new InvalidShiftError(problem);
  }

  // The shifts in scope, matched to the new rule's dates by the date they're
  // on now. Every shift on one of those dates is kept, even when several
  // share a date (e.g. one moved onto another's day with "this shift"), so
  // only shifts on dates the rule drops are deleted.
  const ruleDates = rule ? seriesDates(anchorDate, rule) : [];
  const dates = ruleDates.slice(1);
  const onRule = new Set(ruleDates.map((date) => date.toString()));
  const others = await tx.shift.findMany({
    where: {
      recurrenceId: series.id,
      startTime: { gte: anchor.startTime },
      id: { not: anchor.id },
    },
    orderBy: { startTime: "asc" },
  });
  const kept = others.filter((shift) =>
    onRule.has(plainDateOf(shift.startTime).toString()),
  );
  const keptIds = new Set(kept.map((shift) => shift.id));
  const covered = new Set(
    kept.map((shift) => plainDateOf(shift.startTime).toString()),
  );
  const missing = dates.filter((date) => !covered.has(date.toString()));

  await removeShifts(
    tx,
    { id: { in: others.flatMap((s) => (keptIds.has(s.id) ? [] : [s.id])) } },
    confirmed,
  );
  await applyEdit(tx, current, fields, [
    ...keptIds,
    ...(anchor.id === current.id ? [] : [anchor.id]),
  ]);

  // Starting from the first shift, the series itself changes. From a later
  // one, the old series ends the day before and a new one takes over.
  let recurrenceId: string | null = null;
  if (rule && anchor.id === first.id) {
    await tx.recurringShift.update({
      where: { id: series.id },
      data: ruleData(rule, anchorDate),
    });
    recurrenceId = series.id;
  } else if (rule) {
    const next = await tx.recurringShift.create({
      data: ruleData(rule, anchorDate),
    });
    recurrenceId = next.id;
    await tx.shift.updateMany({
      where: { id: { in: [...keptIds] } },
      data: { recurrenceId },
    });
  }

  const updated = await tx.shift.update({
    where: { id: anchor.id },
    data: {
      ...(anchor.id === current.id && fields),
      recurrenceId,
    },
  });

  if (recurrenceId !== series.id) {
    if (anchor.id === first.id) {
      // No shifts are left in the old series.
      await tx.recurringShift.delete({ where: { id: series.id } });
    } else {
      await tx.recurringShift.update({
        where: { id: series.id },
        data: { endDate: dayBefore(anchor) },
      });
    }
  }

  if (recurrenceId) await copyShift(tx, updated, missing, recurrenceId);
  return updated.id;
}

/**
 * Why an edit of a shift in `series` can't apply to `scope`, or null if it
 * can. The popup only offers the scopes allowed here (see `editScopes`).
 */
function scopeProblem(
  current: Shift,
  series: RecurringShift,
  fields: ShiftFields,
  scope: SeriesScope,
  rule: Recurrence | null | undefined,
) {
  if (scope === "this") {
    return rule === undefined
      ? null
      : "Changing how shifts repeat applies to this and following shifts, or all of them.";
  }
  // Each shift keeps its own date, so moving one to another day can't be
  // copied to the others.
  if (!plainDateOf(fields.startTime).equals(plainDateOf(current.startTime))) {
    return "Moving a shift to another day only applies to that shift.";
  }
  // A new pattern (or none) from a shift in the middle of the series would
  // otherwise restart the series from its first shift.
  if (
    scope === "all" &&
    rule !== undefined &&
    (rule === null || !sameRepeat(series, rule))
  ) {
    return "A new repeat rule applies to this and following shifts only.";
  }
  return null;
}

/**
 * Throws an `InvalidShiftError` when any shift `where` matches now needs fewer
 * volunteers than are assigned to it, offered it or have accepted it. `series`
 * is whether `where` is several shifts of a series, for the message.
 */
async function checkVolunteersNeeded(
  tx: Tx,
  where: Prisma.ShiftWhereInput,
  series: boolean,
) {
  const shifts = await tx.shift.findMany({
    where,
    select: {
      volunteersNeeded: true,
      _count: {
        select: {
          assignments: { where: { status: { in: [...ACTIVE_STATUSES] } } },
        },
      },
    },
  });
  const short = shifts.find(
    ({ volunteersNeeded, _count }) => _count.assignments > volunteersNeeded,
  );
  if (short) {
    const count = short._count.assignments;
    const who = `${count} ${count === 1 ? "volunteer is" : "volunteers are"}`;
    throw new InvalidShiftError(
      series
        ? `${who} assigned to one of these shifts, so they need at least ${count}.`
        : `${who} assigned to this shift, so it needs at least ${count}.`,
    );
  }
}

/**
 * Edits a shift, and the other shifts in `scope` when it's part of a series.
 * `rule` is undefined when the repeat rule didn't change. Returns null when
 * the shift doesn't exist. Throws `ConfirmationRequiredError` when a rule
 * change would remove shifts volunteers were offered, unless `confirmed`.
 */
export function updateShift(
  id: string,
  fields: ShiftFields,
  scope: SeriesScope,
  rule: Recurrence | null | undefined,
  { confirmed = false } = {},
) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.shift.findUnique({
      where: { id },
      include: shiftInclude,
    });
    if (!current) return null;
    if (fields.positionId !== current.positionId) {
      await checkPosition(tx, fields.positionId);
    }

    if (current.recurrence) {
      const problem = scopeProblem(
        current,
        current.recurrence,
        fields,
        scope,
        rule,
      );
      if (problem) throw new InvalidShiftError(problem);
    }

    let resultId = id;
    if (rule !== undefined) {
      resultId = await changeRule(tx, current, fields, scope, rule, confirmed);
    } else if (current.recurrence && scope !== "this") {
      await updateSeries(tx, current, current.recurrence, fields, scope);
    } else {
      await tx.shift.update({ where: { id }, data: fields });
    }

    if (fields.volunteersNeeded < current.volunteersNeeded) {
      const seriesId = scope === "this" ? undefined : current.recurrence?.id;
      await checkVolunteersNeeded(
        tx,
        seriesId ? { recurrenceId: seriesId } : { id: resultId },
        seriesId !== undefined,
      );
    }

    return tx.shift.findUniqueOrThrow({
      where: { id: resultId },
      include: shiftInclude,
    });
  });
}

export type DeleteResult =
  | { status: "deleted" }
  | { status: "not_found" }
  /** Not deleted: some of the shifts have started and were offered to volunteers */
  | { status: "confirmation_required"; affectedVolunteers: number };

/**
 * Deletes a shift, and the other shifts in `scope` when it's part of a
 * series, with their assignments. When any of those shifts has started and
 * was offered to someone, deleting also removes it from their shift history
 * and counts, so it only goes ahead with `confirmed`.
 */
export function deleteShift(
  id: string,
  scope: SeriesScope,
  { confirmed = false } = {},
) {
  return prisma.$transaction(async (tx): Promise<DeleteResult> => {
    const current = await tx.shift.findUnique({
      where: { id },
      include: shiftInclude,
    });
    if (!current) return { status: "not_found" };

    const series = current.recurrence;
    const inScope: Prisma.ShiftWhereInput =
      !series || scope === "this"
        ? { id }
        : scope === "all"
          ? { recurrenceId: series.id }
          : { recurrenceId: series.id, startTime: { gte: current.startTime } };

    if (!confirmed) {
      // Every offer of a started shift shows in shift history, whatever its
      // status, so they all count.
      const affectedVolunteers = await offeredVolunteers(tx, {
        AND: [inScope, { startTime: { lte: new Date() } }],
      });
      if (affectedVolunteers > 0) {
        return { status: "confirmation_required", affectedVolunteers };
      }
    }

    if (!series || scope === "this") {
      await tx.shift.deleteMany({ where: inScope });
    } else if (scope === "all") {
      // Deletes every shift in it too (ON DELETE CASCADE).
      await tx.recurringShift.delete({ where: { id: series.id } });
      return { status: "deleted" };
    } else {
      await tx.shift.deleteMany({ where: inScope });
      await tx.recurringShift.update({
        where: { id: series.id },
        data: { endDate: dayBefore(current) },
      });
    }

    // A series with no shifts left goes too.
    if (
      series &&
      (await tx.shift.count({ where: { recurrenceId: series.id } })) === 0
    ) {
      await tx.recurringShift.delete({ where: { id: series.id } });
    }
    return { status: "deleted" };
  });
}
