export function normalizeWorkerAssignmentIds(
  workerIds: Array<number | string>,
  existingWorkerIds: Array<number | string> = [],
): number[] {
  const seen = new Set<number>();

  for (const existingWorkerId of existingWorkerIds) {
    const parsed = Number(existingWorkerId);
    if (Number.isFinite(parsed) && parsed > 0) {
      seen.add(parsed);
    }
  }

  return workerIds.reduce<number[]>((result, workerId) => {
    const parsed = Number(workerId);
    if (!Number.isFinite(parsed) || parsed <= 0 || seen.has(parsed)) {
      return result;
    }

    seen.add(parsed);
    result.push(parsed);
    return result;
  }, []);
}
