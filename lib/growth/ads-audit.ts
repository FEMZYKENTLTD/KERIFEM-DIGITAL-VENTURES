import { AdsProviderError } from './ads-platforms';

export type AdsFailureAction = 'campaign_action_failed' | 'campaign_action_unknown';

export type AdsFailureAudit = {
  action: AdsFailureAction;
  recorded: boolean;
};

export async function persistAdsAuditEvent(record: () => Promise<boolean>): Promise<boolean> {
  try {
    return await record();
  } catch {
    return false;
  }
}

export async function runAdsMutationAfterAudit<T>(
  recordRequested: () => Promise<boolean>,
  mutate: () => Promise<T>,
): Promise<{ started: false } | { started: true; value: T }> {
  if (!(await persistAdsAuditEvent(recordRequested))) return { started: false };
  return { started: true, value: await mutate() };
}

export async function recordAdsMutationFailure(
  record: (action: AdsFailureAction) => Promise<boolean>,
  error: unknown,
  mutationStarted = true,
): Promise<AdsFailureAudit> {
  const ambiguousError =
    error instanceof AdsProviderError &&
    (error.code === 'unknown' || (mutationStarted && error.code === 'network'));
  const action: AdsFailureAction = ambiguousError
    ? 'campaign_action_unknown'
    : 'campaign_action_failed';

  return {
    action,
    recorded: await persistAdsAuditEvent(() => record(action)),
  };
}
