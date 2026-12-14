export type ColumnWaitSort = "manual" | "oldest" | "newest";

export function sortActivitiesByColumnWait<T extends { columnEnteredAt: string }>(
  activities: readonly T[],
  sort: ColumnWaitSort,
): T[] {
  if (sort === "manual") return [...activities];

  const direction = sort === "oldest" ? 1 : -1;
  return activities
    .map((activity, index) => ({ activity, index, enteredAt: Date.parse(activity.columnEnteredAt) }))
    .sort((left, right) => {
      const difference = left.enteredAt - right.enteredAt;
      return Number.isFinite(difference) && difference !== 0 ? difference * direction : left.index - right.index;
    })
    .map(({ activity }) => activity);
}
