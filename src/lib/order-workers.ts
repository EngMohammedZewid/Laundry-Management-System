export const WORKFLOW_STAGES = ['washing', 'ironing', 'packing', 'delivery', 'general'] as const;
export type OrderAssignmentStage = (typeof WORKFLOW_STAGES)[number];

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

export function normalizeAssignmentStage(stage: string | null | undefined, fallback: string | null | undefined = 'general'): OrderAssignmentStage {
  const normalized = String(stage ?? '').trim().toLowerCase();
  const candidate = normalized || String(fallback ?? 'general').trim().toLowerCase();

  return WORKFLOW_STAGES.includes(candidate as OrderAssignmentStage)
    ? (candidate as OrderAssignmentStage)
    : 'general';
}

export function resolveAssignmentStage(workerRole?: string | null, fallbackStage?: string | null): OrderAssignmentStage {
  const role = String(workerRole ?? '').trim().toLowerCase();
  const directStage = normalizeAssignmentStage(fallbackStage, 'general');

  if (role.includes('iron')) return 'ironing';
  if (role.includes('wash') || role.includes('laundry')) return 'washing';
  if (role.includes('pack')) return 'packing';
  if (role.includes('deliver') || role.includes('driver')) {
    return directStage === 'general' ? 'delivery' : directStage;
  }

  return directStage;
}

export function isActiveAssignment(record: { status?: string | null } | null | undefined): boolean {
  return String(record?.status ?? 'assigned').trim().toLowerCase() === 'assigned';
}

export function getStageLabel(stage: string | null | undefined): string {
  const normalized = normalizeAssignmentStage(stage, 'general');
  const labels: Record<OrderAssignmentStage, string> = {
    washing: 'Washing',
    ironing: 'Ironing',
    packing: 'Packing',
    delivery: 'Delivery',
    general: 'General',
  };

  return labels[normalized];
}
